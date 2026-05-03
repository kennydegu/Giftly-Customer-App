import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  Platform,
  Switch,
  KeyboardAvoidingView,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import { useApp, detectCardBrand, CardBrand, SavedCard } from "@/context/AppContext";
import * as Haptics from "expo-haptics";
import { useStripe, isPlatformPaySupported } from "@/lib/stripe";

const STRIPE_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || "";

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

const BRAND_COLOR_MAP: Record<string, string> = {
  visa: "#1A1F71",
  mastercard: "#EB001B",
  amex: "#2E77BB",
  "american express": "#2E77BB",
  discover: "#FF6000",
  diners: "#0079BE",
  jcb: "#0E4C96",
  unionpay: "#E21836",
  unknown: Colors.light.textMuted,
};

function brandLabel(brand: CardBrand): string {
  return BRAND_LABEL_MAP[String(brand).toLowerCase()] || "Card";
}
function brandColor(brand: CardBrand): string {
  return BRAND_COLOR_MAP[String(brand).toLowerCase()] || Colors.light.textMuted;
}

function CardBrandBadge({ brand, size = 14 }: { brand: CardBrand; size?: number }) {
  return (
    <View style={[styles.brandBadge, { backgroundColor: brandColor(brand) }]}>
      <Text style={[styles.brandBadgeText, { fontSize: size - 2 }]}>{brandLabel(brand).toUpperCase()}</Text>
    </View>
  );
}

export default function PaymentMethodsScreen() {
  const insets = useSafeAreaInsets();
  const {
    savedCards,
    addSavedCard,
    deleteSavedCard,
    setDefaultCard,
    createPaymentMethodFromToken,
    createSetupIntent,
  } = useApp();
  const useStripeTokenization = STRIPE_PUBLISHABLE_KEY.startsWith("pk_");
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const [walletSupported, setWalletSupported] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    if (!useStripeTokenization) return;
    isPlatformPaySupported({ googlePay: { testEnv: true } })
      .then((s) => { if (!cancelled) setWalletSupported(!!s); })
      .catch(() => { if (!cancelled) setWalletSupported(false); });
    return () => { cancelled = true; };
  }, [useStripeTokenization]);
  const walletLabel = Platform.OS === "ios" ? "Apple Pay" : "Google Pay";
  const walletIcon: any = Platform.OS === "ios" ? "logo-apple" : "logo-google";
  const [showForm, setShowForm] = useState(savedCards.length === 0);
  const [number, setNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvv, setCvv] = useState("");
  const [name, setName] = useState("");
  const [makeDefault, setMakeDefault] = useState(true);
  const [saving, setSaving] = useState(false);

  const digits = number.replace(/\D/g, "");
  const detectedBrand = useMemo(() => detectCardBrand(digits), [digits]);
  const isAmex = detectedBrand === "amex";
  const maxLen = isAmex ? 17 : 19;
  const cvvMaxLen = isAmex ? 4 : 3;

  const formatCard = (text: string) => {
    const clean = text.replace(/\D/g, "").slice(0, isAmex ? 15 : 16);
    if (isAmex) {
      // 4-6-5
      return clean.replace(/(\d{4})(\d{0,6})(\d{0,5}).*/, (_, a, b, c) =>
        [a, b, c].filter(Boolean).join(" ")
      );
    }
    return clean.replace(/(.{4})/g, "$1 ").trim();
  };

  const formatExpiry = (text: string) => {
    const clean = text.replace(/\D/g, "").slice(0, 4);
    if (clean.length >= 2) return `${clean.slice(0, 2)}/${clean.slice(2)}`;
    return clean;
  };

  const validExpiry = /^\d{2}\/\d{2}$/.test(expiry) && Number(expiry.slice(0, 2)) >= 1 && Number(expiry.slice(0, 2)) <= 12;
  const validCvv = cvv.length === cvvMaxLen;
  const validNumber = isAmex ? digits.length === 15 : digits.length >= 13 && digits.length <= 16;
  const validName = name.trim().length >= 2;
  const formValid = validNumber && validExpiry && validCvv && validName;

  const resetForm = () => {
    setNumber("");
    setExpiry("");
    setCvv("");
    setName("");
    setMakeDefault(true);
  };

  const handleSave = async () => {
    if (!formValid) {
      Alert.alert("Check details", "Please enter valid card information.");
      return;
    }
    setSaving(true);
    try {
      // Mock/dev path (no STRIPE publishable key): the server stores only the
      // brand/last4/exp + a synthetic `pm_mock_*` id. Never the full PAN.
      await addSavedCard({ number: digits, expiry, name, isDefault: makeDefault });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      resetForm();
      setShowForm(false);
    } catch (e: any) {
      Alert.alert("Couldn't save card", e?.message || "Please try again.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSaving(false);
    }
  };

  // Stripe PaymentSheet path: collect & confirm a SetupIntent so card details
  // never touch our server, then attach the resulting PaymentMethod.
  const handleAddWithStripe = async () => {
    setSaving(true);
    try {
      const intent = await createSetupIntent();
      const initRes = await initPaymentSheet({
        merchantDisplayName: "Giftly",
        customerId: intent.customerId,
        customerEphemeralKeySecret: intent.ephemeralKey,
        setupIntentClientSecret: intent.clientSecret,
        allowsDelayedPaymentMethods: false,
        returnURL: "giftly://stripe-redirect",
      });
      if (initRes.error) throw new Error(initRes.error.message);

      const presentRes = await presentPaymentSheet();
      if (presentRes.error) {
        if (presentRes.error.code === "Canceled") return;
        throw new Error(presentRes.error.message);
      }

      // Hand the SetupIntent id to our server. The server will retrieve it
      // from Stripe, verify it succeeded against THIS user's customer, and
      // only then attach + store the PaymentMethod.
      await createPaymentMethodFromToken(intent.setupIntentId, savedCards.length === 0 || makeDefault);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setShowForm(false);
    } catch (e: any) {
      Alert.alert("Couldn't add card", e?.message || "Please try again.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (card: SavedCard) => {
    Alert.alert(
      "Delete card",
      `Remove ${brandLabel(card.brand)} ending in ${card.last4}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            deleteSavedCard(card.id);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          },
        },
      ]
    );
  };

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.header, { paddingTop: topPad + 16 }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.light.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Payment Methods</Text>
          <View style={{ width: 32 }} />
        </View>

        {savedCards.length === 0 && (
          <View style={styles.tipBanner}>
            <View style={styles.tipIcon}>
              <Ionicons name="flash" size={18} color={Colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.tipTitle}>Recommended</Text>
              <Text style={styles.tipText}>Save a card for 1-tap checkout next time you send a gift.</Text>
            </View>
          </View>
        )}

        {walletSupported && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Wallets</Text>
            <View style={styles.walletRow}>
              <View style={styles.walletThumb}>
                <Ionicons name={walletIcon} size={22} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.cardTopRow}>
                  <Text style={styles.cardBrand}>{walletLabel}</Text>
                  <View style={styles.availableBadge}>
                    <Text style={styles.availableBadgeText}>Available</Text>
                  </View>
                </View>
                <Text style={styles.cardMeta}>
                  Use {walletLabel} at checkout — no card details to enter.
                </Text>
              </View>
            </View>
          </View>
        )}

        {savedCards.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Your Cards</Text>
            {savedCards.map((card) => (
              <View key={card.id} style={styles.cardRow}>
                <View style={[styles.cardThumb, { backgroundColor: brandColor(card.brand) }]}>
                  <Ionicons name="card" size={22} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.cardTopRow}>
                    <Text style={styles.cardBrand}>{brandLabel(card.brand)}</Text>
                    {card.isDefault && (
                      <View style={styles.defaultBadge}>
                        <Text style={styles.defaultBadgeText}>Default</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.cardNumber}>•••• •••• •••• {card.last4}</Text>
                  <Text style={styles.cardMeta}>
                    {card.name ? `${card.name} · ` : ""}Exp {card.expiry}
                  </Text>
                  {!card.isDefault && (
                    <TouchableOpacity onPress={() => setDefaultCard(card.id)} style={styles.setDefaultBtn}>
                      <Text style={styles.setDefaultText}>Set as default</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <TouchableOpacity onPress={() => confirmDelete(card)} style={styles.deleteBtn} hitSlop={10}>
                  <Ionicons name="trash-outline" size={20} color={Colors.error} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {!showForm ? (
          <View style={styles.section}>
            <TouchableOpacity
              style={styles.addBtn}
              onPress={() => (useStripeTokenization ? handleAddWithStripe() : setShowForm(true))}
              activeOpacity={0.85}
              disabled={saving}
            >
              <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
              <Text style={styles.addBtnText}>
                {useStripeTokenization ? "Add card with Stripe" : "Add new card"}
              </Text>
            </TouchableOpacity>
            {useStripeTokenization && (
              <View style={[styles.secureNote, { marginTop: 12 }]}>
                <Ionicons name="shield-checkmark-outline" size={14} color={Colors.success} />
                <Text style={styles.secureNoteText}>
                  Card details are collected by Stripe in a secure sheet — we never see them.
                </Text>
              </View>
            )}
          </View>
        ) : useStripeTokenization ? (
          <View style={styles.section}>
            <View style={styles.formHeader}>
              <Text style={styles.sectionTitle}>Add a Card</Text>
              {savedCards.length > 0 && (
                <TouchableOpacity onPress={() => setShowForm(false)} hitSlop={10}>
                  <Text style={styles.cancelLink}>Cancel</Text>
                </TouchableOpacity>
              )}
            </View>
            <TouchableOpacity
              style={styles.saveBtn}
              onPress={handleAddWithStripe}
              disabled={saving}
              activeOpacity={0.9}
            >
              <Ionicons name="lock-closed" size={18} color="#fff" />
              <Text style={styles.saveBtnText}>
                {saving ? "Opening Stripe…" : "Continue with Stripe"}
              </Text>
            </TouchableOpacity>
            <View style={styles.secureNote}>
              <Ionicons name="shield-checkmark-outline" size={14} color={Colors.success} />
              <Text style={styles.secureNoteText}>
                Card details are collected by Stripe in a secure sheet — we never see them.
              </Text>
            </View>
          </View>
        ) : (
          <View style={styles.section}>
            <View style={styles.formHeader}>
              <Text style={styles.sectionTitle}>Add a Card</Text>
              {savedCards.length > 0 && (
                <TouchableOpacity onPress={() => { resetForm(); setShowForm(false); }} hitSlop={10}>
                  <Text style={styles.cancelLink}>Cancel</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Card Number</Text>
              <View style={styles.inputRow}>
                <Ionicons name="card-outline" size={18} color={Colors.light.textMuted} />
                <TextInput
                  style={styles.cardInput}
                  value={number}
                  onChangeText={(t) => setNumber(formatCard(t))}
                  placeholder="1234 5678 9012 3456"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="number-pad"
                  maxLength={maxLen}
                />
                {digits.length >= 2 && <CardBrandBadge brand={detectedBrand} />}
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
                  onChangeText={(t) => setCvv(t.replace(/\D/g, "").slice(0, cvvMaxLen))}
                  placeholder={isAmex ? "1234" : "123"}
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="number-pad"
                  maxLength={cvvMaxLen}
                  secureTextEntry
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Name on Card</Text>
              <TextInput
                style={styles.smallInput}
                value={name}
                onChangeText={setName}
                placeholder="John Smith"
                placeholderTextColor={Colors.light.textMuted}
                autoCapitalize="words"
              />
            </View>

            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleLabel}>Set as default</Text>
                <Text style={styles.toggleSub}>Use this card automatically at checkout</Text>
              </View>
              <Switch
                value={makeDefault}
                onValueChange={setMakeDefault}
                trackColor={{ false: Colors.light.border, true: Colors.primary }}
                thumbColor="#fff"
              />
            </View>

            <TouchableOpacity
              style={[styles.saveBtn, !formValid && styles.saveBtnDisabled]}
              onPress={handleSave}
              disabled={!formValid || saving}
              activeOpacity={0.9}
            >
              <Ionicons name="lock-closed" size={18} color="#fff" />
              <Text style={styles.saveBtnText}>Save Card</Text>
            </TouchableOpacity>

            <View style={styles.secureNote}>
              <Ionicons name="shield-checkmark-outline" size={14} color={Colors.success} />
              <Text style={styles.secureNoteText}>
                {useStripeTokenization
                  ? "Card details go directly to Stripe — we never see or store your card number."
                  : "Demo mode — only the brand and last 4 digits are stored. Configure Stripe to enable real card vaulting."}
              </Text>
            </View>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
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
  tipBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 20,
    marginBottom: 8,
    padding: 14,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  tipIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FFF2D6",
    alignItems: "center",
    justifyContent: "center",
  },
  tipTitle: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  tipText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  section: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 14,
  },
  cardRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
    marginBottom: 10,
  },
  cardThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTopRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardBrand: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  defaultBadge: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  defaultBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    color: "#fff",
    letterSpacing: 0.5,
  },
  cardNumber: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
    marginTop: 4,
    letterSpacing: 1,
  },
  cardMeta: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  setDefaultBtn: { marginTop: 6 },
  setDefaultText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  deleteBtn: { padding: 6 },
  addBtn: {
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
  addBtnText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
  },
  formHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cancelLink: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
    marginBottom: 14,
  },
  inputGroup: { marginBottom: 14 },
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
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 6,
    marginBottom: 8,
  },
  toggleLabel: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  toggleSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  saveBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    marginTop: 8,
  },
  saveBtnDisabled: { opacity: 0.5 },
  saveBtnText: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
  secureNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    justifyContent: "center",
  },
  secureNoteText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
  },
  brandBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  walletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
  },
  walletThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#000",
  },
  availableBadge: {
    backgroundColor: Colors.success,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  availableBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    color: "#fff",
    letterSpacing: 0.5,
  },
  brandBadgeText: {
    fontFamily: "Inter_700Bold",
    color: "#fff",
    letterSpacing: 0.5,
  },
});
