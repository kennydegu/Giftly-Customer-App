import React, { useState, useCallback } from "react";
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
  Image,
  KeyboardAvoidingView,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";
import { ContactsPicker } from "@/components/ContactsPicker";
import { GiftWrapStep } from "@/components/GiftWrapStep";
import type { RecordedMemo } from "@/components/VoiceMemoRecorder";
import { themeIdForOccasion } from "@/lib/coverArtThemes";
import { uploadVoiceMemo } from "@/lib/voiceMemoUpload";

const OCCASIONS = [
  "Birthday", "Anniversary", "Congrats", "Thank You",
  "Just Because", "Get Well", "Holiday", "Graduation",
];

type Step = "restaurant" | "check" | "review" | "recipient";

interface CheckItem {
  name: string;
  description?: string;
  price: number;
  quantity: number;
}

interface CheckData {
  found: boolean;
  checkNumber: string;
  tableNumber?: string;
  serverName?: string;
  items: CheckItem[];
  subtotal: number;
  status: string;
}

interface Restaurant {
  id: string;
  name: string;
  address: string;
  city: string;
  cuisineType?: string;
  photos?: string[];
  rating?: number;
  priceRange?: string;
  posEnabled?: boolean;
}

export default function CoverTabScreen() {
  const insets = useSafeAreaInsets();
  const { user, apiGet, apiPost } = useApp();

  const [step, setStep] = useState<Step>("restaurant");
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  const [restaurantSearch, setRestaurantSearch] = useState("");
  const [checkNumber, setCheckNumber] = useState("");
  const [checkData, setCheckData] = useState<CheckData | null>(null);
  const [manualAmount, setManualAmount] = useState("");
  const [coverFullTab, setCoverFullTab] = useState(true);
  const [recipientPhone, setRecipientPhone] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [occasion, setOccasion] = useState("");
  const [message, setMessage] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const [showManualEntry, setShowManualEntry] = useState(Platform.OS === "web");
  const [ctaHeight, setCtaHeight] = useState(0);
  // Gift-wrap state — same shape as gift-builder (cover art + voice memo).
  const [coverArtTheme, setCoverArtTheme] = useState<string>(() => themeIdForOccasion(""));
  const [voiceMemo, setVoiceMemo] = useState<RecordedMemo | null>(null);
  const [coverArtTouched, setCoverArtTouched] = useState(false);

  React.useEffect(() => {
    if (!coverArtTouched) setCoverArtTheme(themeIdForOccasion(occasion));
  }, [occasion, coverArtTouched]);

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  const { data: restaurantsData, isLoading: loadingRestaurants } = useQuery({
    queryKey: ["restaurants", "all"],
    queryFn: () => apiGet("/restaurants?limit=50"),
  });

  const allRestaurants: Restaurant[] = restaurantsData?.restaurants || [];
  const filteredRestaurants = restaurantSearch.trim()
    ? allRestaurants.filter(
        (r) =>
          r.name.toLowerCase().includes(restaurantSearch.toLowerCase()) ||
          r.city.toLowerCase().includes(restaurantSearch.toLowerCase()) ||
          (r.cuisineType || "").toLowerCase().includes(restaurantSearch.toLowerCase())
      )
    : allRestaurants;

  const formatPhone = (text: string) => {
    const cleaned = text.replace(/\D/g, "");
    if (cleaned.length <= 3) return cleaned;
    if (cleaned.length <= 6) return `(${cleaned.slice(0, 3)}) ${cleaned.slice(3)}`;
    return `(${cleaned.slice(0, 3)}) ${cleaned.slice(3, 6)}-${cleaned.slice(6, 10)}`;
  };

  const handleLookupCheck = async () => {
    if (!checkNumber.trim()) {
      Alert.alert("Missing info", "Please enter a check or table number");
      return;
    }
    if (!selectedRestaurant) return;

    setLookingUp(true);
    try {
      const data = await apiGet(`/restaurants/${selectedRestaurant.id}/check/${checkNumber.trim()}`);
      setCheckData(data);
      setStep("review");
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (e: any) {
      // If check not found, still go to review with manual entry
      setCheckData({ found: false, checkNumber: checkNumber.trim(), items: [], subtotal: 0, status: "open" });
      setStep("review");
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } finally {
      setLookingUp(false);
    }
  };

  const getEffectiveAmount = () => {
    if (checkData?.found && coverFullTab) {
      return checkData.subtotal;
    }
    const val = parseFloat(manualAmount.replace(/[^0-9.]/g, ""));
    return isNaN(val) ? 0 : val;
  };

  const subtotal = getEffectiveAmount();
  const fee = Math.round(subtotal * 0.1 * 100) / 100;
  const total = Math.round((subtotal + fee) * 100) / 100;

  const handleProceedToRecipient = () => {
    if (subtotal <= 0) {
      Alert.alert("Invalid amount", "Please enter an amount greater than $0");
      return;
    }
    setStep("recipient");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handleSubmit = async () => {
    const digits = recipientPhone.replace(/\D/g, "");
    if (digits.length !== 10) {
      Alert.alert("Missing info", "Please enter a valid recipient phone number");
      return;
    }
    if (!user) {
      Alert.alert("Sign in required", "Please sign in to send a gift");
      router.push("/(auth)/login");
      return;
    }
    if (!selectedRestaurant) return;

    // Build the items array for the gift
    const giftItems = checkData?.found && coverFullTab
      ? checkData.items.map((i) => ({
          name: i.name,
          price: i.price,
          quantity: i.quantity,
        }))
      : [
          {
            name: `Tab at ${selectedRestaurant.name}`,
            price: subtotal,
            quantity: 1,
          },
        ];

    setSubmitting(true);
    try {
      // Upload voice memo (if any) before creating the gift — same pattern
      // as the menu builder so a failed upload aborts the flow before we
      // create a gift row missing its memo.
      let voiceMemoUrl: string | undefined;
      let voiceMemoSeconds: number | undefined;
      if (voiceMemo) {
        try {
          voiceMemoUrl = await uploadVoiceMemo(apiPost, voiceMemo.uri);
          voiceMemoSeconds = voiceMemo.durationSeconds;
        } catch (e: any) {
          Alert.alert("Voice memo upload failed", e?.message || "Please try again.");
          setSubmitting(false);
          return;
        }
      }

      const result = await apiPost("/gifts", {
        restaurantId: selectedRestaurant.id,
        recipientPhone: `+1${digits}`,
        recipientName: recipientName || undefined,
        message: message || undefined,
        occasion: occasion || undefined,
        giftType: "tab",
        checkNumber: checkData?.checkNumber || checkNumber.trim(),
        tabItems: giftItems,
        tabSubtotal: subtotal,
        coverArtTheme,
        voiceMemoUrl,
        voiceMemoSeconds,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace({ pathname: "/checkout", params: { giftId: result.gift?.id } });
    } catch (e: any) {
      Alert.alert("Error", e.message || "Failed to create gift");
    } finally {
      setSubmitting(false);
    }
  };

  const goBack = () => {
    if (step === "check") setStep("restaurant");
    else if (step === "review") setStep("check");
    else if (step === "recipient") setStep("review");
    else router.back();
  };

  const stepIndex = { restaurant: 0, check: 1, review: 2, recipient: 3 }[step];

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.container, { paddingTop: topPad }]}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={goBack} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.light.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Cover a Tab</Text>
            <Text style={styles.headerSubtitle}>Pay for someone's meal right now</Text>
          </View>
        </View>

        {/* Step progress */}
        <View style={styles.stepRow}>
          {["1", "2", "3", "4"].map((n, i) => (
            <React.Fragment key={n}>
              <View style={[styles.stepDot, i <= stepIndex && styles.stepDotActive]}>
                {i < stepIndex ? (
                  <Ionicons name="checkmark" size={12} color="#fff" />
                ) : (
                  <Text style={[styles.stepDotText, i <= stepIndex && styles.stepDotTextActive]}>{n}</Text>
                )}
              </View>
              {i < 3 && <View style={[styles.stepLine, i < stepIndex && styles.stepLineActive]} />}
            </React.Fragment>
          ))}
        </View>

        {/* ── STEP 1: Restaurant ── */}
        {step === "restaurant" && (
          <View style={{ flex: 1 }}>
            <Text style={styles.stepLabel}>Select a restaurant</Text>
            <View style={styles.searchBar}>
              <Ionicons name="search" size={18} color={Colors.light.textMuted} />
              <TextInput
                style={styles.searchInput}
                value={restaurantSearch}
                onChangeText={setRestaurantSearch}
                placeholder="Search by name, city, or cuisine..."
                placeholderTextColor={Colors.light.textMuted}
                autoCapitalize="none"
                clearButtonMode="while-editing"
              />
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
              {loadingRestaurants ? (
                <ActivityIndicator color={Colors.primary} style={{ padding: 40 }} />
              ) : filteredRestaurants.length === 0 ? (
                <Text style={styles.emptyText}>No restaurants found</Text>
              ) : (
                filteredRestaurants.map((r) => (
                  <TouchableOpacity
                    key={r.id}
                    style={styles.restaurantRow}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      setSelectedRestaurant(r);
                      setStep("check");
                    }}
                    activeOpacity={0.85}
                  >
                    <Image
                      source={{ uri: r.photos?.[0] || "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=200" }}
                      style={styles.restaurantThumb}
                      resizeMode="cover"
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.restaurantName}>{r.name}</Text>
                      <Text style={styles.restaurantMeta}>{r.cuisineType || "Restaurant"} · {r.city}</Text>
                      {r.posEnabled && (
                        <View style={styles.posBadge}>
                          <Ionicons name="flash" size={11} color={Colors.primary} />
                          <Text style={styles.posBadgeText}>Live check lookup</Text>
                        </View>
                      )}
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={Colors.light.textMuted} />
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        )}

        {/* ── STEP 2: Check Number ── */}
        {step === "check" && selectedRestaurant && (
          <ScrollView contentContainerStyle={{ flex: 1 }} keyboardShouldPersistTaps="handled">
            <View style={styles.selectedRestaurantBanner}>
              <Ionicons name="restaurant" size={16} color={Colors.primary} />
              <Text style={styles.selectedRestaurantName}>{selectedRestaurant.name}</Text>
            </View>

            <Text style={styles.stepLabel}>Enter the check or table number</Text>
            <Text style={styles.stepHint}>
              You'll find this on the receipt or table placard at the restaurant.
            </Text>

            <View style={styles.checkInputWrapper}>
              <Ionicons name="receipt-outline" size={22} color={Colors.light.textMuted} style={{ marginRight: 10 }} />
              <TextInput
                style={styles.checkInput}
                value={checkNumber}
                onChangeText={setCheckNumber}
                placeholder="e.g. 1042 or Table 7"
                placeholderTextColor={Colors.light.textMuted}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={handleLookupCheck}
              />
            </View>

            {selectedRestaurant.posEnabled && (
              <View style={styles.posInfoBox}>
                <Ionicons name="flash-outline" size={16} color={Colors.primary} />
                <Text style={styles.posInfoText}>
                  This restaurant has live check lookup — we'll pull the order details automatically.
                </Text>
              </View>
            )}

            <TouchableOpacity
              style={[styles.primaryBtn, lookingUp && styles.primaryBtnDisabled]}
              onPress={handleLookupCheck}
              disabled={lookingUp}
              activeOpacity={0.9}
            >
              {lookingUp ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name="search" size={20} color="#fff" />
                  <Text style={styles.primaryBtnText}>Look Up Check</Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
        )}

        {/* ── STEP 3: Review Check ── */}
        {step === "review" && checkData && selectedRestaurant && (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: ctaHeight + insets.bottom + 24 }}>
            <View style={styles.selectedRestaurantBanner}>
              <Ionicons name="restaurant" size={16} color={Colors.primary} />
              <Text style={styles.selectedRestaurantName}>{selectedRestaurant.name}</Text>
              <Text style={styles.checkNumLabel}>Check #{checkData.checkNumber}</Text>
            </View>

            {checkData.found ? (
              <>
                {/* Check details from POS */}
                <View style={styles.checkCard}>
                  <View style={styles.checkCardHeader}>
                    <View style={styles.checkFoundBadge}>
                      <Ionicons name="checkmark-circle" size={16} color="#22c55e" />
                      <Text style={styles.checkFoundText}>Check found</Text>
                    </View>
                    {checkData.tableNumber && (
                      <Text style={styles.tableNum}>Table {checkData.tableNumber}</Text>
                    )}
                  </View>

                  {checkData.items.map((item, idx) => (
                    <View key={idx} style={styles.checkItem}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.checkItemName}>{item.name}</Text>
                        {item.description && (
                          <Text style={styles.checkItemDesc}>{item.description}</Text>
                        )}
                      </View>
                      <Text style={styles.checkItemPrice}>
                        {item.quantity > 1 ? `${item.quantity}× ` : ""}${(item.price * item.quantity).toFixed(2)}
                      </Text>
                    </View>
                  ))}

                  <View style={styles.checkDivider} />
                  <View style={styles.checkTotal}>
                    <Text style={styles.checkTotalLabel}>Tab Total</Text>
                    <Text style={styles.checkTotalValue}>${checkData.subtotal.toFixed(2)}</Text>
                  </View>
                </View>

                {/* Cover option */}
                <Text style={styles.stepLabel}>How much would you like to cover?</Text>
                <View style={styles.coverToggle}>
                  <TouchableOpacity
                    style={[styles.coverOption, coverFullTab && styles.coverOptionActive]}
                    onPress={() => { setCoverFullTab(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
                  >
                    <Ionicons name="card" size={20} color={coverFullTab ? "#fff" : Colors.light.textSecondary} />
                    <Text style={[styles.coverOptionText, coverFullTab && styles.coverOptionTextActive]}>
                      Full tab (${checkData.subtotal.toFixed(2)})
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.coverOption, !coverFullTab && styles.coverOptionActive]}
                    onPress={() => { setCoverFullTab(false); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
                  >
                    <Ionicons name="create" size={20} color={!coverFullTab ? "#fff" : Colors.light.textSecondary} />
                    <Text style={[styles.coverOptionText, !coverFullTab && styles.coverOptionTextActive]}>
                      Custom amount
                    </Text>
                  </TouchableOpacity>
                </View>

                {!coverFullTab && (
                  <View style={styles.amountInput}>
                    <Text style={styles.dollarSign}>$</Text>
                    <TextInput
                      style={styles.amountTextInput}
                      value={manualAmount}
                      onChangeText={setManualAmount}
                      placeholder="0.00"
                      placeholderTextColor={Colors.light.textMuted}
                      keyboardType="decimal-pad"
                      autoFocus
                    />
                  </View>
                )}
              </>
            ) : (
              <>
                {/* No POS / check not found — manual entry */}
                <View style={styles.manualBox}>
                  <Ionicons name="information-circle-outline" size={22} color={Colors.accent} />
                  <Text style={styles.manualBoxText}>
                    We couldn't pull the check automatically. Enter the amount you'd like to cover and your friend can use it toward their meal.
                  </Text>
                </View>

                <Text style={styles.stepLabel}>How much would you like to cover?</Text>
                <View style={styles.amountInput}>
                  <Text style={styles.dollarSign}>$</Text>
                  <TextInput
                    style={styles.amountTextInput}
                    value={manualAmount}
                    onChangeText={setManualAmount}
                    placeholder="0.00"
                    placeholderTextColor={Colors.light.textMuted}
                    keyboardType="decimal-pad"
                    autoFocus
                  />
                </View>
              </>
            )}

            {/* Summary */}
            {subtotal > 0 && (
              <View style={styles.summaryCard}>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>You're covering</Text>
                  <Text style={styles.summaryValue}>${subtotal.toFixed(2)}</Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Convenience fee (10%)</Text>
                  <Text style={styles.summaryValue}>${fee.toFixed(2)}</Text>
                </View>
                <View style={[styles.summaryRow, styles.summaryTotalRow]}>
                  <Text style={styles.summaryTotal}>Total charge</Text>
                  <Text style={styles.summaryTotalValue}>${total.toFixed(2)}</Text>
                </View>
              </View>
            )}
          </ScrollView>
        )}

        {/* ── STEP 4: Recipient + Message ── */}
        {step === "recipient" && (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: ctaHeight + insets.bottom + 24 }}>
            <View style={styles.selectedRestaurantBanner}>
              <Ionicons name="card" size={16} color={Colors.primary} />
              <Text style={styles.selectedRestaurantName}>Covering ${subtotal.toFixed(2)} at {selectedRestaurant?.name}</Text>
            </View>

            <View style={styles.recipientHeader}>
              <Text style={styles.stepLabel}>Who are you covering?</Text>
            </View>

            {Platform.OS !== "web" && (
              <View style={{ paddingHorizontal: 20, paddingTop: 4 }}>
                <TouchableOpacity
                  style={styles.chooseRecipientBtn}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setShowContacts(true);
                  }}
                  activeOpacity={0.9}
                >
                  <Ionicons name="people" size={20} color="#fff" />
                  <Text style={styles.chooseRecipientBtnText}>
                    {recipientPhone ? "Choose a different recipient" : "Choose recipient"}
                  </Text>
                  <Ionicons name="chevron-forward" size={18} color="#fff" />
                </TouchableOpacity>

                {!showManualEntry && !recipientPhone && (
                  <TouchableOpacity
                    style={styles.manualToggle}
                    onPress={() => setShowManualEntry(true)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.manualToggleText}>Enter number manually</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {(showManualEntry || recipientPhone || Platform.OS === "web") && (
              <View style={styles.section}>
                <Text style={styles.inputLabel}>Their phone number *</Text>
                <View style={styles.phoneRow}>
                  <Text style={styles.countryCode}>+1</Text>
                  <TextInput
                    style={styles.phoneInput}
                    value={recipientPhone}
                    onChangeText={(t) => setRecipientPhone(formatPhone(t))}
                    placeholder="(555) 000-0000"
                    placeholderTextColor={Colors.light.textMuted}
                    keyboardType="phone-pad"
                    maxLength={14}
                  />
                </View>
              </View>
            )}

            <View style={styles.section}>
              <Text style={styles.inputLabel}>Their name (optional)</Text>
              <TextInput
                style={styles.textInputFull}
                value={recipientName}
                onChangeText={setRecipientName}
                placeholder="First name"
                placeholderTextColor={Colors.light.textMuted}
                autoCapitalize="words"
              />
            </View>

            <View style={styles.section}>
              <Text style={styles.inputLabel}>Occasion</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {OCCASIONS.map((o) => (
                  <TouchableOpacity
                    key={o}
                    style={[styles.pill, occasion === o && styles.pillActive]}
                    onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setOccasion(o === occasion ? "" : o); }}
                  >
                    <Text style={[styles.pillText, occasion === o && styles.pillTextActive]}>{o}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            <View style={styles.section}>
              <GiftWrapStep
                themeId={coverArtTheme}
                onThemeChange={(id) => {
                  setCoverArtTouched(true);
                  setCoverArtTheme(id);
                }}
                message={message}
                onMessageChange={setMessage}
                voiceMemo={voiceMemo}
                onVoiceMemoChange={setVoiceMemo}
                recipientName={recipientName}
                occasion={occasion}
              />
            </View>

            {/* Final summary */}
            <View style={styles.summaryCard}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Tab amount</Text>
                <Text style={styles.summaryValue}>${subtotal.toFixed(2)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Convenience fee (10%)</Text>
                <Text style={styles.summaryValue}>${fee.toFixed(2)}</Text>
              </View>
              <View style={[styles.summaryRow, styles.summaryTotalRow]}>
                <Text style={styles.summaryTotal}>Total charge</Text>
                <Text style={styles.summaryTotalValue}>${total.toFixed(2)}</Text>
              </View>
            </View>
          </ScrollView>
        )}

        {/* Bottom CTAs */}
        {step === "review" && (
          <View
            onLayout={(e) => setCtaHeight(e.nativeEvent.layout.height)}
            style={[styles.cta, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 16) }]}
          >
            <TouchableOpacity
              style={[styles.primaryBtn, subtotal <= 0 && styles.primaryBtnDisabled]}
              onPress={handleProceedToRecipient}
              disabled={subtotal <= 0}
              activeOpacity={0.9}
            >
              <Ionicons name="arrow-forward" size={20} color="#fff" />
              <Text style={styles.primaryBtnText}>Continue · ${total.toFixed(2)}</Text>
            </TouchableOpacity>
          </View>
        )}

        {step === "recipient" && (
          <View
            onLayout={(e) => setCtaHeight(e.nativeEvent.layout.height)}
            style={[styles.cta, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 16) }]}
          >
            <TouchableOpacity
              style={[styles.primaryBtn, submitting && styles.primaryBtnDisabled]}
              onPress={handleSubmit}
              disabled={submitting}
              activeOpacity={0.9}
            >
              {submitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name="card-outline" size={20} color="#fff" />
                  <Text style={styles.primaryBtnText}>Proceed to Payment · ${total.toFixed(2)}</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}
      </View>
      <ContactsPicker
        visible={showContacts}
        onClose={() => setShowContacts(false)}
        onSelect={(name, phone) => {
          setRecipientName(name);
          setRecipientPhone(phone);
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  backBtn: { padding: 4 },
  headerTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  headerSubtitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginTop: 1,
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 24,
    paddingVertical: 14,
    gap: 0,
  },
  stepDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.light.surface,
    borderWidth: 2,
    borderColor: Colors.light.border,
    alignItems: "center",
    justifyContent: "center",
  },
  stepDotActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  stepDotText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    color: Colors.light.textMuted,
  },
  stepDotTextActive: { color: "#fff" },
  stepLine: {
    flex: 1,
    height: 2,
    backgroundColor: Colors.light.border,
  },
  stepLineActive: { backgroundColor: Colors.primary },
  stepLabel: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
  },
  stepHint: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    paddingHorizontal: 20,
    paddingBottom: 16,
    lineHeight: 20,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.light.card,
    marginHorizontal: 20,
    marginBottom: 12,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.light.text,
  },
  emptyText: {
    textAlign: "center",
    paddingTop: 40,
    fontSize: 15,
    color: Colors.light.textMuted,
    fontFamily: "Inter_400Regular",
  },
  restaurantRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    gap: 14,
  },
  restaurantThumb: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
  },
  restaurantName: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
    marginBottom: 3,
  },
  restaurantMeta: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
  },
  posBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  posBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  selectedRestaurantBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.primary + "10",
    paddingHorizontal: 20,
    paddingVertical: 10,
    flexWrap: "wrap",
  },
  selectedRestaurantName: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
    flex: 1,
  },
  checkNumLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.primary,
    opacity: 0.7,
  },
  checkInputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.light.card,
    marginHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    height: 58,
    marginBottom: 16,
  },
  checkInput: {
    flex: 1,
    fontSize: 17,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  posInfoBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: Colors.primary + "10",
    marginHorizontal: 20,
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  posInfoText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.primary,
    lineHeight: 19,
  },
  primaryBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    marginHorizontal: 20,
    marginTop: 16,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  primaryBtnDisabled: { opacity: 0.5 },
  primaryBtnText: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
  checkCard: {
    marginHorizontal: 20,
    marginTop: 12,
    backgroundColor: Colors.light.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 18,
    marginBottom: 20,
  },
  checkCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  checkFoundBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  checkFoundText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: "#22c55e",
  },
  tableNum: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  checkItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    gap: 8,
  },
  checkItemName: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  checkItemDesc: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  checkItemPrice: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  checkDivider: {
    height: 1,
    backgroundColor: Colors.light.border,
    marginVertical: 12,
  },
  checkTotal: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  checkTotalLabel: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  checkTotalValue: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
  },
  coverToggle: {
    flexDirection: "row",
    gap: 10,
    marginHorizontal: 20,
    marginBottom: 16,
  },
  coverOption: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
  },
  coverOptionActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  coverOptionText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
  },
  coverOptionTextActive: { color: "#fff" },
  manualBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: Colors.accent + "15",
    marginHorizontal: 20,
    borderRadius: 14,
    padding: 14,
    marginTop: 12,
    marginBottom: 8,
  },
  manualBoxText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.text,
    lineHeight: 19,
  },
  amountInput: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.light.card,
    marginHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    paddingHorizontal: 20,
    height: 64,
    marginBottom: 20,
    gap: 4,
  },
  dollarSign: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    color: Colors.light.textSecondary,
  },
  amountTextInput: {
    flex: 1,
    fontSize: 32,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  summaryCard: {
    marginHorizontal: 20,
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 10,
    marginTop: 8,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  summaryLabel: {
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
  },
  summaryValue: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  summaryTotalRow: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingTop: 12,
    marginTop: 2,
  },
  summaryTotal: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  summaryTotalValue: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
  },
  recipientHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingRight: 20,
  },
  contactsBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: Colors.primary + "15",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  contactsBtnText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  chooseRecipientBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingHorizontal: 18,
    paddingVertical: 16,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 3,
  },
  chooseRecipientBtnText: {
    flex: 1,
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
  manualToggle: {
    alignSelf: "center",
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 4,
  },
  manualToggleText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
    textDecorationLine: "underline",
  },
  section: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  inputLabel: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  phoneRow: {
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
  countryCode: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  phoneInput: {
    flex: 1,
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  textInputFull: {
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    height: 52,
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  pill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
  },
  pillActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  pillText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  pillTextActive: { color: "#fff" },
  messageInput: {
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.light.text,
    height: 100,
    lineHeight: 22,
  },
  charCount: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    textAlign: "right",
    marginTop: 6,
  },
  cta: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingTop: 16,
    backgroundColor: Colors.light.background,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
});
