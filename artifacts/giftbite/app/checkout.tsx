import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Platform,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import { useApp, SavedCard, type PublicProfile } from "@/context/AppContext";
import { RecipientHintCard, buildHintSentence } from "@/components/RecipientHintCard";
import * as Haptics from "expo-haptics";
import {
  useStripe,
  PlatformPay,
  PlatformPayButton,
  isPlatformPaySupported,
  confirmPlatformPayPayment,
} from "@/lib/stripe";

const STRIPE_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || "";
const MERCHANT_COUNTRY_CODE =
  process.env.EXPO_PUBLIC_STRIPE_MERCHANT_COUNTRY || "US";
const STRIPE_TOKENIZATION_ENABLED = STRIPE_PUBLISHABLE_KEY.startsWith("pk_");

const BRAND_LABEL_MAP: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "Amex",
  "american express": "Amex",
  discover: "Discover",
  diners: "Diners",
  jcb: "JCB",
  unionpay: "UnionPay",
  unknown: "Card",
};
function brandLabel(brand: string) {
  return BRAND_LABEL_MAP[String(brand).toLowerCase()] || "Card";
}

export default function CheckoutScreen() {
  const { giftId } = useLocalSearchParams<{ giftId: string }>();
  const insets = useSafeAreaInsets();
  const { apiGet, apiPost, clearCart, savedCards, defaultCard, refreshSavedCards, fetchPublicProfile } = useApp();
  useStripe(); // ensure Stripe context is initialized for PlatformPay APIs
  const [gift, setGift] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [walletPaying, setWalletPaying] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [ctaHeight, setCtaHeight] = useState(0);
  const [walletSupported, setWalletSupported] = useState(false);
  const [recipientProfile, setRecipientProfile] = useState<PublicProfile | null>(null);
  // Inline error message shown above the Pay CTA. We render this inline
  // (instead of relying solely on Alert.alert) because RN's Alert on web
  // uses window.alert(), which is blocked inside the Replit preview iframe
  // — without an inline fallback the button silently appears to do nothing.
  const [payError, setPayError] = useState<string | null>(null);

  useEffect(() => {
    refreshSavedCards();
  }, [refreshSavedCards]);

  useEffect(() => {
    let cancelled = false;
    if (!STRIPE_TOKENIZATION_ENABLED) {
      setWalletSupported(false);
      return;
    }
    isPlatformPaySupported({ googlePay: { testEnv: true } })
      .then((supported) => {
        if (!cancelled) setWalletSupported(!!supported);
      })
      .catch(() => {
        if (!cancelled) setWalletSupported(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedCardId && defaultCard) setSelectedCardId(defaultCard.id);
  }, [defaultCard, selectedCardId]);

  useEffect(() => {
    if (giftId) {
      apiGet(`/gifts/${giftId}`).then((d) => {
        setGift(d.gift);
        setLoading(false);
      }).catch(() => setLoading(false));
    }
  }, [giftId]);

  // Fetch the recipient's public profile so we can show a last-second
  // dietary/allergy hint inside the Gift Summary card.
  useEffect(() => {
    const phone = gift?.recipientPhone;
    if (!phone) {
      setRecipientProfile(null);
      return;
    }
    let cancelled = false;
    fetchPublicProfile(phone)
      .then((p) => { if (!cancelled) setRecipientProfile(p); })
      .catch(() => { if (!cancelled) setRecipientProfile(null); });
    return () => { cancelled = true; };
  }, [gift?.recipientPhone, fetchPublicProfile]);

  const selectedCard: SavedCard | null =
    savedCards.find((c) => c.id === selectedCardId) || defaultCard || null;

  const handlePay = async () => {
    setPayError(null);
    if (!selectedCard) {
      setPayError("Please add a payment method to continue.");
      return;
    }
    setPaying(true);
    try {
      await apiPost(`/payments/gift/${giftId}`, {
        paymentMethodId: selectedCard.id,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      clearCart();
      router.replace({ pathname: "/gift-confirmation", params: { giftId } });
    } catch (e: any) {
      const msg: string = e?.message || "Please try again";
      setPayError(msg);
      // Keep the Alert for native — on web it no-ops inside the iframe, but
      // on iOS/Android it's still the most visible error surface.
      if (Platform.OS !== "web") {
        Alert.alert("Payment failed", msg);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPaying(false);
    }
  };

  const handleWalletPay = async () => {
    if (!gift) return;
    setPayError(null);
    setWalletPaying(true);
    try {
      const intent = await apiPost(`/payments/gift/${giftId}/payment-intent`, {});
      if (!intent?.clientSecret) {
        throw new Error("Could not start wallet payment");
      }

      const isApple = Platform.OS === "ios";
      const params: any = isApple
        ? {
            applePay: {
              cartItems: [
                {
                  label: gift.restaurantName ? `Gift · ${gift.restaurantName}` : "Giftly Gift",
                  amount: Number(gift.totalAmount).toFixed(2),
                  paymentType: PlatformPay.PaymentType.Immediate,
                },
              ],
              merchantCountryCode: MERCHANT_COUNTRY_CODE,
              currencyCode: "USD",
            },
          }
        : {
            googlePay: {
              testEnv: true,
              merchantName: "Giftly",
              merchantCountryCode: MERCHANT_COUNTRY_CODE,
              currencyCode: "USD",
            },
          };

      const result = await confirmPlatformPayPayment(intent.clientSecret, params);
      if (result.error) {
        if (result.error.code === "Canceled") return;
        throw new Error(result.error.message);
      }

      await apiPost(`/payments/gift/${giftId}`, {
        paymentIntentId: intent.paymentIntentId,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      clearCart();
      router.replace({ pathname: "/gift-confirmation", params: { giftId } });
    } catch (e: any) {
      const msg: string = e?.message || "Please try again";
      setPayError(msg);
      if (Platform.OS !== "web") {
        Alert.alert("Payment failed", msg);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setWalletPaying(false);
    }
  };

  // Heuristic: any server error mentioning "demo" means the saved card is a
  // legacy mock card from before Stripe went live. Offer a one-tap shortcut
  // to Payment Methods so the user can remove it and add a real card.
  const needsCardReset = !!payError && /demo/i.test(payError);

  const showWallet = walletSupported && Platform.OS !== "web";
  const walletLabel = Platform.OS === "ios" ? "Apple Pay" : "Google Pay";

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  const total = gift?.totalAmount || 0;
  const hasCards = savedCards.length > 0;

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
              {gift.scheduledFor ? (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Delivery</Text>
                  <Text style={[styles.summaryValue, { color: Colors.primary }]}>
                    Scheduled for {new Date(gift.scheduledFor).toLocaleDateString("en-US", { month: "long", day: "numeric" })}
                  </Text>
                </View>
              ) : (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Delivery</Text>
                  <Text style={styles.summaryValue}>Sending now</Text>
                </View>
              )}
              <View style={[styles.summaryRow, styles.totalRow]}>
                <Text style={styles.totalLabel}>Total</Text>
                <Text style={styles.totalValue}>${total.toFixed(2)}</Text>
              </View>
              {recipientProfile && buildHintSentence(recipientProfile, gift.recipientName) && (
                <View style={styles.hintWrap}>
                  <RecipientHintCard
                    profile={recipientProfile}
                    recipientName={gift.recipientName}
                  />
                </View>
              )}
            </View>
          </View>
        )}

        {/* Payment method */}
        <View style={styles.section}>
          <View style={styles.payHeaderRow}>
            <Text style={styles.sectionTitle}>Payment Method</Text>
            {hasCards && (
              <TouchableOpacity onPress={() => setShowPicker((v) => !v)} hitSlop={10}>
                <Text style={styles.changeLink}>{showPicker ? "Done" : "Change"}</Text>
              </TouchableOpacity>
            )}
          </View>

          {!hasCards ? (
            <TouchableOpacity
              style={styles.addCardBtn}
              onPress={() => router.push("/payment-methods")}
              activeOpacity={0.85}
            >
              <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
              <Text style={styles.addCardBtnText}>Add a payment method</Text>
            </TouchableOpacity>
          ) : showPicker ? (
            <View style={{ gap: 10 }}>
              {savedCards.map((card) => {
                const selected = selectedCard?.id === card.id;
                return (
                  <TouchableOpacity
                    key={card.id}
                    onPress={() => { setSelectedCardId(card.id); setShowPicker(false); }}
                    style={[styles.cardOption, selected && styles.cardOptionSelected]}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="card" size={20} color={selected ? Colors.primary : Colors.light.textMuted} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardOptionTitle}>
                        {brandLabel(card.brand)} •••• {card.last4}
                      </Text>
                      <Text style={styles.cardOptionMeta}>Exp {card.expiry}</Text>
                    </View>
                    {selected && <Ionicons name="checkmark-circle" size={20} color={Colors.primary} />}
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                style={styles.addCardBtn}
                onPress={() => router.push("/payment-methods")}
                activeOpacity={0.85}
              >
                <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
                <Text style={styles.addCardBtnText}>Add new card</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.savedCard}>
              <View style={styles.savedCardThumb}>
                <Ionicons name="card" size={22} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.savedCardTitle}>
                  {selectedCard ? `${brandLabel(selectedCard.brand)} •••• ${selectedCard.last4}` : "No card selected"}
                </Text>
                {selectedCard && (
                  <Text style={styles.savedCardMeta}>Exp {selectedCard.expiry}</Text>
                )}
              </View>
            </View>
          )}

          {showWallet && (
            <View style={styles.walletWrap}>
              <View style={styles.walletDivider}>
                <View style={styles.walletDividerLine} />
                <Text style={styles.walletDividerText}>or pay instantly</Text>
                <View style={styles.walletDividerLine} />
              </View>
              <PlatformPayButton
                type={
                  Platform.OS === "ios"
                    ? PlatformPay.ButtonType.Pay
                    : PlatformPay.ButtonType.Pay
                }
                appearance={PlatformPay.ButtonStyle.Black}
                disabled={walletPaying || paying}
                onPress={handleWalletPay}
                style={styles.walletButton}
              />
              <Text style={styles.walletHint}>
                Pay with {walletLabel} — no card details needed.
              </Text>
            </View>
          )}

          <View style={styles.secureNote}>
            <Ionicons name="shield-checkmark-outline" size={16} color={Colors.success} />
            <Text style={styles.secureNoteText}>
              Cards are vaulted with Stripe. Payments are charged via Stripe on confirmation.
            </Text>
          </View>
        </View>

        <View style={{ height: ctaHeight + 16 }} />
      </ScrollView>

      {/* Pay CTA */}
      <View
        onLayout={(e) => setCtaHeight(e.nativeEvent.layout.height)}
        style={[styles.cta, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 16) }]}
      >
        {payError && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle" size={18} color="#B91C1C" />
            <View style={{ flex: 1 }}>
              <Text style={styles.errorBannerText}>{payError}</Text>
              {needsCardReset && (
                <TouchableOpacity
                  onPress={() => router.push("/payment-methods")}
                  activeOpacity={0.8}
                  style={styles.errorBannerCta}
                >
                  <Text style={styles.errorBannerCtaText}>Update payment method →</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
        <TouchableOpacity
          style={[styles.payBtn, (!selectedCard || paying || walletPaying) && styles.payBtnDisabled]}
          onPress={handlePay}
          disabled={paying || walletPaying || !selectedCard}
          activeOpacity={0.9}
        >
          {paying ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="shield-checkmark" size={20} color="#fff" />
              <Text style={styles.payBtnText}>
                {selectedCard
                  ? `Pay $${total.toFixed(2)} & Send Gift`
                  : showWallet
                    ? `Use ${walletLabel} above`
                    : "Add a card to pay"}
              </Text>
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
  summaryRow: { flexDirection: "row", justifyContent: "space-between" },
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
  hintWrap: { marginTop: 4 },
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
  savedCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
  },
  savedCardThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.primary,
  },
  savedCardTitle: { fontSize: 15, fontFamily: "Inter_700Bold", color: Colors.light.text },
  savedCardMeta: { fontSize: 13, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, marginTop: 2 },
  cardOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
  },
  cardOptionSelected: { borderColor: Colors.primary, borderWidth: 2 },
  cardOptionTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  cardOptionMeta: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, marginTop: 2 },
  addCardBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderStyle: "dashed",
    backgroundColor: Colors.light.surface,
  },
  addCardBtnText: { fontSize: 15, fontFamily: "Inter_700Bold", color: Colors.primary },
  secureNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 16,
  },
  secureNoteText: {
    flex: 1,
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
  payBtnDisabled: { opacity: 0.6 },
  payBtnText: { fontSize: 17, fontFamily: "Inter_700Bold", color: "#fff" },
  errorBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "#FEF2F2",
    borderColor: "#FCA5A5",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  errorBannerText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: "#B91C1C",
    lineHeight: 18,
  },
  errorBannerCta: {
    marginTop: 6,
    alignSelf: "flex-start",
  },
  errorBannerCtaText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    color: "#B91C1C",
    textDecorationLine: "underline",
  },
  walletWrap: { marginTop: 16, gap: 10 },
  walletDivider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  walletDividerLine: { flex: 1, height: 1, backgroundColor: Colors.light.border },
  walletDividerText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  walletButton: {
    width: "100%",
    height: 50,
    borderRadius: 14,
  },
  walletHint: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    textAlign: "center",
  },
});
