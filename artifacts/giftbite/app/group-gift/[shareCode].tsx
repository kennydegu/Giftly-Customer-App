import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Platform,
  TextInput,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp, type SavedCard } from "@/context/AppContext";
import * as Haptics from "expo-haptics";
import {
  PlatformPay,
  PlatformPayButton,
  isPlatformPaySupported,
  confirmPlatformPayPayment,
  useStripe,
} from "@/lib/stripe";
import type { GroupGiftPublic } from "@/types/group-gift";

function brandLabel(brand: string): string {
  const b = (brand || "").toLowerCase();
  if (b === "visa") return "Visa";
  if (b === "mastercard") return "Mastercard";
  if (b === "amex" || b === "american_express") return "Amex";
  if (b === "discover") return "Discover";
  return brand || "Card";
}

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === "string") return m;
  }
  return "Please try again.";
}

const STRIPE_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || "";
const MERCHANT_COUNTRY_CODE = process.env.EXPO_PUBLIC_STRIPE_MERCHANT_COUNTRY || "US";
const STRIPE_TOKENIZATION_ENABLED = STRIPE_PUBLISHABLE_KEY.startsWith("pk_");

const PRESET_AMOUNTS = [10, 20, 50, 100];

export default function GroupGiftContributeScreen() {
  const { shareCode } = useLocalSearchParams<{ shareCode: string }>();
  const insets = useSafeAreaInsets();
  const { apiGet, apiPost, user, savedCards, defaultCard, refreshSavedCards } = useApp();
  useStripe();
  const qc = useQueryClient();

  const [amount, setAmount] = useState<number>(20);
  const [customAmount, setCustomAmount] = useState<string>("");
  const [walletSupported, setWalletSupported] = useState(false);
  const [paying, setPaying] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);

  React.useEffect(() => { refreshSavedCards(); }, [refreshSavedCards]);

  React.useEffect(() => {
    let cancelled = false;
    if (!STRIPE_TOKENIZATION_ENABLED) return;
    isPlatformPaySupported({ googlePay: { testEnv: true } })
      .then((s) => { if (!cancelled) setWalletSupported(!!s); })
      .catch(() => { if (!cancelled) setWalletSupported(false); });
    return () => { cancelled = true; };
  }, []);

  const { data, isLoading, refetch } = useQuery<{ groupGift: GroupGiftPublic }>({
    queryKey: ["group-gift-share", shareCode],
    queryFn: () => apiGet(`/group-gifts/share/${shareCode}`),
    enabled: !!shareCode,
  });

  const g: GroupGiftPublic | undefined = data?.groupGift;
  const target = Number(g?.targetAmount || 0);
  const collected = Number(g?.collectedAmount || 0);
  const remaining = Math.max(0, target - collected);
  const pct = target > 0 ? Math.min(100, Math.round((collected / target) * 100)) : 0;
  const closed = !!g && (g.status === "sent" || g.status === "cancelled");
  const fullyFunded = !!g && g.status === "funded";

  const effectiveAmount = customAmount.trim()
    ? Number(customAmount) || 0
    : amount;

  // Resolve the active payment method: explicit pick wins, else default.
  const selectedCard: SavedCard | null =
    (selectedCardId && savedCards.find((c) => c.id === selectedCardId)) ||
    defaultCard ||
    savedCards[0] ||
    null;
  const hasCards = savedCards.length > 0;

  const contribute = async (paymentMethodId?: string, paymentIntentId?: string) => {
    if (!g) return;
    if (effectiveAmount <= 0) {
      Alert.alert("Pick an amount", "Choose how much you'd like to chip in.");
      return;
    }
    setPaying(true);
    try {
      await apiPost(`/group-gifts/${g.id}/contribute`, {
        amount: effectiveAmount,
        ...(paymentMethodId ? { paymentMethodId } : {}),
        ...(paymentIntentId ? { paymentIntentId } : {}),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      qc.invalidateQueries({ queryKey: ["group-gift-share", shareCode] });
      qc.invalidateQueries({ queryKey: ["group-gifts"] });
      Alert.alert("Thanks for chipping in! 🎉", `You contributed $${effectiveAmount.toFixed(2)}.`);
      refetch();
    } catch (e: unknown) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Payment failed", errorMessage(e));
    } finally {
      setPaying(false);
    }
  };

  const handleCardPay = () => {
    if (!user) {
      Alert.alert("Sign in required", "Please sign in to chip in.");
      router.push("/(auth)/login");
      return;
    }
    if (!selectedCard) {
      Alert.alert("Add a card", "You'll need a saved card to chip in.", [
        { text: "Cancel", style: "cancel" },
        { text: "Add card", onPress: () => router.push("/payment-methods") },
      ]);
      return;
    }
    contribute(selectedCard.id);
  };

  const handleWalletPay = async () => {
    if (!user) {
      Alert.alert("Sign in required", "Please sign in to chip in.");
      router.push("/(auth)/login");
      return;
    }
    if (!g) return;
    setPaying(true);
    try {
      const intent = await apiPost(`/group-gifts/${g.id}/contribute/payment-intent`, {
        amount: effectiveAmount,
      });
      if (!intent?.clientSecret) throw new Error("Could not start wallet payment");

      const isApple = Platform.OS === "ios";
      const platformParams = (isApple
        ? {
            applePay: {
              cartItems: [
                {
                  label: `Group gift · ${g.restaurantName}`,
                  amount: effectiveAmount.toFixed(2),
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
          }) as Parameters<typeof confirmPlatformPayPayment>[1];

      const result = await confirmPlatformPayPayment(intent.clientSecret, platformParams);
      if (result.error) {
        if (result.error.code === "Canceled") { setPaying(false); return; }
        throw new Error(result.error.message);
      }
      await contribute(undefined, intent.paymentIntentId);
    } catch (e: unknown) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Payment failed", errorMessage(e));
      setPaying(false);
    }
  };

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  if (isLoading || !g) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  const showWallet = walletSupported && Platform.OS !== "web" && !closed;

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={{ paddingBottom: 200 }} showsVerticalScrollIndicator={false}>
        <View style={[styles.header, { paddingTop: topPad + 16 }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.light.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Chip In</Text>
        </View>

        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>{g.organizer?.name || "A friend"} started a group gift</Text>
          <Text style={styles.heroTitle}>{g.restaurantName}</Text>
          {g.recipientName && <Text style={styles.heroSub}>For {g.recipientName}</Text>}
          {g.occasion && <Text style={styles.heroOccasion}>{g.occasion}</Text>}

          <View style={styles.progressRow}>
            <Text>
              <Text style={styles.progressBig}>${collected.toFixed(2)}</Text>
              <Text style={styles.progressSmall}> of ${target.toFixed(2)}</Text>
            </Text>
            <Text style={styles.progressMeta}>
              {pct}% · {g.contributorCount} {g.contributorCount === 1 ? "friend" : "friends"}
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${pct}%` }]} />
          </View>

          {g.message && (
            <Text style={styles.giftMessage}>"{g.message}"</Text>
          )}
        </View>

        {!!g.items?.length && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>What's in the gift</Text>
            {g.items.map((it, idx) => (
              <View key={idx} style={styles.itemRow}>
                <Text style={styles.itemName} numberOfLines={1}>
                  {it.name}{it.quantity > 1 ? ` ×${it.quantity}` : ""}
                </Text>
                <Text style={styles.itemPrice}>${(it.price * (it.quantity || 1)).toFixed(2)}</Text>
              </View>
            ))}
          </View>
        )}

        {!!g.contributorFirstNames?.length && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>
              {g.contributorCount} {g.contributorCount === 1 ? "friend" : "friends"} chipped in
            </Text>
            <Text style={styles.hint} numberOfLines={2}>
              {g.contributorFirstNames.slice(0, 6).join(", ")}
              {g.contributorFirstNames.length > 6 ? ` +${g.contributorFirstNames.length - 6} more` : ""}
            </Text>
          </View>
        )}

        {closed ? (
          <View style={styles.statusBanner}>
            <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
            <Text style={styles.statusBannerText}>
              {g.status === "sent" ? "This gift has been sent." : "This pool was cancelled."}
            </Text>
          </View>
        ) : (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>How much do you want to chip in?</Text>
            {fullyFunded && (
              <Text style={styles.fundedHint}>
                The pool is fully funded! You can still pad it if you'd like.
              </Text>
            )}
            <View style={styles.amountGrid}>
              {PRESET_AMOUNTS.map((a) => (
                <TouchableOpacity
                  key={a}
                  style={[styles.amountChip, !customAmount && amount === a && styles.amountChipActive]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setAmount(a);
                    setCustomAmount("");
                  }}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.amountChipText,
                      !customAmount && amount === a && styles.amountChipTextActive,
                    ]}
                  >
                    ${a}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.customAmountRow}>
              <Text style={styles.customAmountCurrency}>$</Text>
              <TextInput
                style={styles.customAmountInput}
                value={customAmount}
                onChangeText={(t) => setCustomAmount(t.replace(/[^0-9.]/g, ""))}
                placeholder="Custom amount"
                placeholderTextColor={Colors.light.textMuted}
                keyboardType="decimal-pad"
              />
            </View>
            {remaining > 0 && (
              <Text style={styles.hint}>${remaining.toFixed(2)} still needed to reach the target.</Text>
            )}
            <Text style={styles.hint}>Contributions are non-refundable.</Text>
          </View>
        )}
      </ScrollView>

      {!closed && (
        <View
          style={[
            styles.cta,
            { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 16) },
          ]}
        >
          {!user ? (
            <TouchableOpacity
              style={styles.payBtn}
              onPress={() => router.push("/(auth)/login")}
              activeOpacity={0.9}
            >
              <Ionicons name="log-in-outline" size={18} color="#fff" />
              <Text style={styles.payBtnText}>Sign in to chip in</Text>
            </TouchableOpacity>
          ) : (
            <>
              {hasCards && (
                <View style={styles.pmRow}>
                  <Ionicons name="card-outline" size={18} color={Colors.light.textMuted} />
                  <Text style={styles.pmLabel} numberOfLines={1}>
                    {selectedCard
                      ? `${brandLabel(selectedCard.brand)} •••• ${selectedCard.last4}`
                      : "Choose a card"}
                  </Text>
                  <TouchableOpacity onPress={() => setShowPicker((v) => !v)} hitSlop={10}>
                    <Text style={styles.pmChange}>{showPicker ? "Done" : "Change"}</Text>
                  </TouchableOpacity>
                </View>
              )}
              {hasCards && showPicker && (
                <View style={styles.pmList}>
                  {savedCards.map((card) => {
                    const sel = selectedCard?.id === card.id;
                    return (
                      <TouchableOpacity
                        key={card.id}
                        style={[styles.pmOption, sel && styles.pmOptionSelected]}
                        onPress={() => {
                          setSelectedCardId(card.id);
                          setShowPicker(false);
                        }}
                        activeOpacity={0.85}
                      >
                        <Ionicons
                          name="card"
                          size={18}
                          color={sel ? Colors.primary : Colors.light.textMuted}
                        />
                        <Text style={styles.pmOptionText}>
                          {brandLabel(card.brand)} •••• {card.last4}
                        </Text>
                        {sel && (
                          <Ionicons name="checkmark-circle" size={18} color={Colors.primary} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    style={styles.pmOption}
                    onPress={() => router.push("/payment-methods")}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="add-circle-outline" size={18} color={Colors.primary} />
                    <Text style={[styles.pmOptionText, { color: Colors.primary }]}>
                      Add new card
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
              <TouchableOpacity
                style={[styles.payBtn, paying && styles.payBtnDisabled]}
                onPress={handleCardPay}
                disabled={paying}
                activeOpacity={0.9}
              >
                {paying ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="card" size={18} color="#fff" />
                    <Text style={styles.payBtnText}>
                      Chip in ${effectiveAmount.toFixed(2)}
                      {selectedCard ? ` · ${brandLabel(selectedCard.brand)} ····${selectedCard.last4}` : ""}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
              {showWallet && (
                <PlatformPayButton
                  type={PlatformPay.ButtonType.Pay}
                  appearance={PlatformPay.ButtonStyle.Black}
                  disabled={paying}
                  onPress={handleWalletPay}
                  style={styles.walletBtn}
                />
              )}
            </>
          )}
        </View>
      )}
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
    paddingBottom: 12,
    gap: 12,
  },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 22, fontFamily: "Inter_700Bold", color: Colors.light.text },
  heroCard: {
    margin: 20,
    marginTop: 4,
    padding: 20,
    borderRadius: 18,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 6,
  },
  heroEyebrow: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  heroTitle: { fontSize: 22, fontFamily: "Inter_700Bold", color: Colors.light.text },
  heroSub: { fontSize: 14, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary },
  heroOccasion: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  progressRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginTop: 12,
  },
  progressBig: { fontSize: 22, fontFamily: "Inter_700Bold", color: Colors.primary },
  progressSmall: { fontSize: 14, color: Colors.light.textSecondary },
  progressMeta: { fontSize: 12, fontFamily: "Inter_600SemiBold", color: Colors.light.textMuted },
  progressTrack: {
    height: 10,
    backgroundColor: Colors.light.surface,
    borderRadius: 5,
    overflow: "hidden",
    marginTop: 6,
  },
  progressFill: { height: "100%", backgroundColor: Colors.primary },
  giftMessage: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
    fontStyle: "italic",
    marginTop: 10,
  },
  section: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16, gap: 10 },
  sectionLabel: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    color: Colors.light.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  itemRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 6,
  },
  itemName: { flex: 1, fontSize: 14, color: Colors.light.text },
  itemPrice: { fontSize: 14, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  amountGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  amountChip: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
  },
  amountChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  amountChipText: { fontSize: 15, fontFamily: "Inter_700Bold", color: Colors.light.text },
  amountChipTextActive: { color: "#fff" },
  customAmountRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    height: 50,
    gap: 6,
  },
  customAmountCurrency: { fontSize: 18, fontFamily: "Inter_700Bold", color: Colors.light.text },
  customAmountInput: { flex: 1, fontSize: 16, color: Colors.light.text },
  hint: { fontSize: 12, color: Colors.light.textSecondary },
  fundedHint: { fontSize: 13, color: Colors.success, fontFamily: "Inter_600SemiBold" },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    margin: 20,
    padding: 14,
    borderRadius: 12,
    backgroundColor: Colors.success + "15",
  },
  statusBannerText: { flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  cta: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: Colors.light.background,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    gap: 10,
  },
  payBtn: {
    backgroundColor: Colors.success,
    borderRadius: 14,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  payBtnDisabled: { opacity: 0.6 },
  payBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },
  walletBtn: { width: "100%", height: 48, borderRadius: 14 },
  pmRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 4,
    paddingBottom: 4,
  },
  pmLabel: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  pmChange: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  pmList: { gap: 8, marginBottom: 4 },
  pmOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
  },
  pmOptionSelected: { borderColor: Colors.primary, borderWidth: 2 },
  pmOptionText: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
});
