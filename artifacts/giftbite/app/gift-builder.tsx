import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Image,
  Platform,
  ActivityIndicator,
  Alert,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import { useApp, type PublicProfile } from "@/context/AppContext";
import * as Haptics from "expo-haptics";
import { ContactsPicker } from "@/components/ContactsPicker";
import { RecipientHintCard, buildHintSentence } from "@/components/RecipientHintCard";
import { GiftWrapStep } from "@/components/GiftWrapStep";
import type { RecordedMemo } from "@/components/VoiceMemoRecorder";
import { themeIdForOccasion } from "@/lib/coverArtThemes";
import { uploadVoiceMemo } from "@/lib/voiceMemoUpload";

const OCCASIONS = [
  "Birthday", "Anniversary", "Congrats", "Thank You",
  "Just Because", "Get Well", "Holiday", "Graduation",
];

interface RecommendationResult {
  item: {
    id: string;
    name: string;
    price: number;
    photo: string | null;
    category: string;
    dietaryTags: string[];
    restaurantId: string;
  } | null;
  reasons: {
    matchedTags: string[];
    isFavorite: boolean;
    recipientName: string | null;
  } | null;
}

// Build the human-friendly justification sentence shown on the recommendation
// card. Returns null when there's nothing meaningful to say (caller should
// then suppress the card entirely rather than show an empty reason).
export function buildRecommendationReason(
  matchedTags: string[],
  isFavorite: boolean,
  recipientName: string | null,
): string | null {
  // Preserve canonical hyphenation ("nut-free" stays "nut-free") so the copy
  // reads the way product wrote it in the spec.
  const tags = matchedTags.slice();
  const name = recipientName?.trim() || null;
  const possessive = name ? `${name}'s` : "their";

  const formatList = (parts: string[]): string => {
    if (parts.length === 0) return "";
    if (parts.length === 1) return parts[0];
    if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
    return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
  };

  if (tags.length > 0 && isFavorite) {
    return `it's ${formatList(tags)}, and matches ${possessive} favorites.`;
  }
  if (tags.length > 0) {
    return `it's ${formatList(tags)}.`;
  }
  if (isFavorite) {
    return `it's one of ${possessive} favorites.`;
  }
  return null;
}

export default function GiftBuilderScreen() {
  const insets = useSafeAreaInsets();
  const { cart, cartRestaurantId, removeFromCart, updateCartQuantity, clearCart, apiGet, apiPost, user, fetchPublicProfile, addToCart } = useApp();
  const [recipientPhone, setRecipientPhone] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [message, setMessage] = useState("");
  const [occasion, setOccasion] = useState("");
  const [loading, setLoading] = useState(false);
  const [restaurantData, setRestaurantData] = useState<{ restaurant?: { id: string; name: string } } | null>(null);
  const [showContacts, setShowContacts] = useState(false);
  const [recipientProfile, setRecipientProfile] = useState<PublicProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [showManualEntry, setShowManualEntry] = useState(Platform.OS === "web");
  const [ctaHeight, setCtaHeight] = useState(0);
  const [recommendation, setRecommendation] = useState<RecommendationResult | null>(null);
  const [recommendationDismissed, setRecommendationDismissed] = useState(false);
  // Birthday-scheduled delivery: when toggled on, the gift is held until the
  // recipient's next birthday and notifications fire that morning.
  const [scheduleForBirthday, setScheduleForBirthday] = useState(false);
  // Gift-wrap state. coverArtTheme tracks which themed envelope/card the
  // recipient sees on the reveal screen, voiceMemo holds a local recording
  // until checkout (uploaded to GCS just before POST /gifts).
  const [coverArtTheme, setCoverArtTheme] = useState<string>(() => themeIdForOccasion(""));
  const [voiceMemo, setVoiceMemo] = useState<RecordedMemo | null>(null);
  const [coverArtTouched, setCoverArtTouched] = useState(false);
  // Group-gift mode: when true, the sender is starting a pool that friends
  // chip into. They don't get charged at this step; instead the CTA creates
  // the pool and routes to the share screen.
  const [giftMode, setGiftMode] = useState<"solo" | "group">("solo");
  // Editable funding target for group mode. Empty string means "use the
  // computed item total" — we resolve this lazily on submit.
  const [groupTarget, setGroupTarget] = useState<string>("");

  // When the sender picks an occasion (and hasn't already manually picked a
  // cover), suggest a matching theme so the wrap auto-aligns with the vibe.
  useEffect(() => {
    if (!coverArtTouched) {
      setCoverArtTheme(themeIdForOccasion(occasion));
    }
  }, [occasion, coverArtTouched]);

  React.useEffect(() => {
    if (cartRestaurantId) {
      apiGet(`/restaurants/${cartRestaurantId}`).then((d) => setRestaurantData(d));
    }
  }, [cartRestaurantId]);

  // Reset the birthday-delivery toggle whenever the recipient changes — it
  // shouldn't persist when the sender picks someone new.
  useEffect(() => {
    setScheduleForBirthday(false);
  }, [recipientPhone]);

  // Compute the next occurrence of a recipient's MM-DD birthday (today or
  // later). Returns null when the profile doesn't expose a birthday.
  const nextBirthday = React.useMemo<Date | null>(() => {
    const mmdd = recipientProfile?.birthday;
    if (!mmdd || !/^\d{2}-\d{2}$/.test(mmdd)) return null;
    const [m, d] = mmdd.split("-").map((s) => Number(s));
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const candidate = new Date(today.getFullYear(), m - 1, d);
    if (candidate.getTime() < today.getTime()) {
      candidate.setFullYear(candidate.getFullYear() + 1);
    }
    return candidate;
  }, [recipientProfile?.birthday]);

  const birthdayLabel = nextBirthday
    ? nextBirthday.toLocaleDateString("en-US", { month: "long", day: "numeric" })
    : null;

  // Debounced public-profile + recommendation lookup as the sender types the
  // recipient's phone. Both fire from the same debounce cycle so the card and
  // the preferences panel appear together.
  useEffect(() => {
    const digits = recipientPhone.replace(/\D/g, "");
    if (digits.length !== 10) {
      setRecipientProfile(null);
      setRecommendation(null);
      setRecommendationDismissed(false);
      setProfileLoading(false);
      return;
    }
    const e164 = `+1${digits}`;
    setProfileLoading(true);
    setRecommendationDismissed(false);
    // Clear any prior recommendation immediately so a stale card from a
    // previous recipient or restaurant can't sit visible during the debounce
    // window before the new lookup resolves.
    setRecommendation(null);
    let cancelled = false;
    const handle = setTimeout(async () => {
      try {
        const profile = await fetchPublicProfile(e164);
        if (cancelled) return;
        setRecipientProfile(profile);
        if (profile.exists && profile.name && !recipientName) {
          setRecipientName(profile.name);
        }
        if (profile.exists && profile.sharingEnabled !== false && cartRestaurantId) {
          try {
            const rec = await apiGet(
              `/recommendations?phone=${encodeURIComponent(e164)}&restaurantId=${encodeURIComponent(cartRestaurantId)}`,
            );
            if (cancelled) return;
            setRecommendation(rec);
          } catch {
            if (!cancelled) setRecommendation(null);
          }
        } else {
          setRecommendation(null);
        }
      } finally {
        if (!cancelled) setProfileLoading(false);
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(handle);
      setProfileLoading(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipientPhone, cartRestaurantId]);

  const subtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);
  const fee = subtotal * 0.1;
  const total = subtotal + fee;

  const formatPhone = (text: string) => {
    const cleaned = text.replace(/\D/g, "");
    if (cleaned.length <= 3) return cleaned;
    if (cleaned.length <= 6) return `(${cleaned.slice(0, 3)}) ${cleaned.slice(3)}`;
    return `(${cleaned.slice(0, 3)}) ${cleaned.slice(3, 6)}-${cleaned.slice(6, 10)}`;
  };

  const getE164 = () => {
    const digits = recipientPhone.replace(/\D/g, "");
    return `+1${digits}`;
  };

  // Start a group-gift pool. Skips voice-memo upload and birthday scheduling
  // (out of scope for v1 group gifts) and routes to the share screen instead
  // of checkout — the organizer doesn't pay anything here.
  const handleStartGroup = async () => {
    const digits = recipientPhone.replace(/\D/g, "");
    if (digits.length !== 10) {
      Alert.alert("Missing info", "Please enter a valid recipient phone number");
      return;
    }
    if (!user) {
      Alert.alert("Sign in required", "Please sign in to start a group gift");
      router.push("/(auth)/login");
      return;
    }
    const parsedTarget = groupTarget.trim() ? Number(groupTarget) : NaN;
    const targetAmount = Number.isFinite(parsedTarget) && parsedTarget > 0
      ? parsedTarget
      : total;
    setLoading(true);
    try {
      const result = await apiPost("/group-gifts", {
        restaurantId: cartRestaurantId,
        recipientPhone: getE164(),
        recipientName: recipientName || undefined,
        message: message || undefined,
        occasion: occasion || undefined,
        items: cart.map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity })),
        targetAmount,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      clearCart();
      router.replace({
        pathname: "/group-gift-share",
        params: { shareCode: result.groupGift?.shareCode },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to start group gift";
      Alert.alert("Error", msg);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckout = async () => {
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

    setLoading(true);
    try {
      const useScheduled = scheduleForBirthday && nextBirthday;

      // Upload the voice memo (if present) before creating the gift so the
      // server stores the resulting objectPath alongside the rest of the
      // gift wrap. We deliberately do this before POST /gifts so a failed
      // upload aborts the whole flow rather than leaving an orphan gift.
      let voiceMemoUrl: string | undefined;
      let voiceMemoSeconds: number | undefined;
      if (voiceMemo) {
        try {
          voiceMemoUrl = await uploadVoiceMemo(apiPost, voiceMemo.uri);
          voiceMemoSeconds = voiceMemo.durationSeconds;
        } catch (e) {
          Alert.alert(
            "Voice memo upload failed",
            e instanceof Error ? e.message : "Please try again or send without a voice memo.",
          );
          setLoading(false);
          return;
        }
      }

      const giftData = {
        restaurantId: cartRestaurantId,
        recipientPhone: getE164(),
        recipientName: recipientName || undefined,
        message: message || undefined,
        occasion: occasion || undefined,
        items: cart.map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity })),
        scheduledFor: useScheduled ? nextBirthday!.toISOString() : undefined,
        coverArtTheme,
        voiceMemoUrl,
        voiceMemoSeconds,
      };

      const result = await apiPost("/gifts", giftData);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace({
        pathname: "/checkout",
        params: {
          giftId: result.gift?.id,
          scheduledFor: useScheduled ? nextBirthday!.toISOString() : undefined,
        },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to create gift";
      Alert.alert("Error", msg);
    } finally {
      setLoading(false);
    }
  };

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  if (cart.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: topPad + 20 }]}>
        <View style={styles.empty}>
          <Ionicons name="gift-outline" size={56} color={Colors.light.textMuted} />
          <Text style={styles.emptyTitle}>Your gift is empty</Text>
          <Text style={styles.emptySubtitle}>Go browse a restaurant and add items</Text>
          <TouchableOpacity style={styles.browseBtn} onPress={() => router.back()}>
            <Text style={styles.browseBtnText}>Browse Restaurants</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: topPad + 16 }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.light.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Build Your Gift</Text>
        </View>

        {/* Solo / Group mode toggle */}
        <View style={styles.modeToggleWrap}>
          <TouchableOpacity
            style={[styles.modeChip, giftMode === "solo" && styles.modeChipActive]}
            onPress={() => {
              Haptics.selectionAsync();
              setGiftMode("solo");
            }}
            activeOpacity={0.85}
          >
            <Ionicons
              name="person"
              size={14}
              color={giftMode === "solo" ? "#fff" : Colors.light.textSecondary}
            />
            <Text style={[styles.modeChipText, giftMode === "solo" && styles.modeChipTextActive]}>
              Solo Gift
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeChip, giftMode === "group" && styles.modeChipActive]}
            onPress={() => {
              Haptics.selectionAsync();
              setGiftMode("group");
            }}
            activeOpacity={0.85}
          >
            <Ionicons
              name="people"
              size={14}
              color={giftMode === "group" ? "#fff" : Colors.light.textSecondary}
            />
            <Text style={[styles.modeChipText, giftMode === "group" && styles.modeChipTextActive]}>
              Group Gift
            </Text>
          </TouchableOpacity>
        </View>

        {/* Restaurant banner */}
        {restaurantData?.restaurant && (
          <View style={styles.restaurantBanner}>
            <Ionicons name="restaurant" size={18} color={Colors.primary} />
            <Text style={styles.restaurantBannerText}>{restaurantData.restaurant.name}</Text>
          </View>
        )}

        {/* Items */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Gift Items</Text>
          {cart.map((item) => (
            <View key={item.menuItemId} style={styles.cartItem}>
              {item.photo && (
                <Image source={{ uri: item.photo }} style={styles.cartItemImage} resizeMode="cover" />
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.cartItemName}>{item.name}</Text>
                <Text style={styles.cartItemPrice}>${(item.price * item.quantity).toFixed(2)}</Text>
              </View>
              <View style={styles.qtyControls}>
                <TouchableOpacity
                  style={styles.qtyBtn}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    if (item.quantity <= 1) removeFromCart(item.menuItemId);
                    else updateCartQuantity(item.menuItemId, item.quantity - 1);
                  }}
                >
                  <Ionicons name={item.quantity <= 1 ? "trash-outline" : "remove"} size={16} color={item.quantity <= 1 ? Colors.error : Colors.light.text} />
                </TouchableOpacity>
                <Text style={styles.qtyValue}>{item.quantity}</Text>
                <TouchableOpacity
                  style={styles.qtyBtn}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    updateCartQuantity(item.menuItemId, item.quantity + 1);
                  }}
                >
                  <Ionicons name="add" size={16} color={Colors.light.text} />
                </TouchableOpacity>
              </View>
            </View>
          ))}

          <TouchableOpacity
            style={styles.addMoreBtn}
            onPress={() => router.back()}
          >
            <Ionicons name="add-circle-outline" size={18} color={Colors.primary} />
            <Text style={styles.addMoreText}>Add more items</Text>
          </TouchableOpacity>
        </View>

        {/* Recipient */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Who is this for?</Text>
          {Platform.OS !== "web" && (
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
          )}

          {Platform.OS === "web" && (
            <TouchableOpacity
              style={styles.chooseRecipientBtnDisabled}
              onPress={() =>
                Alert.alert(
                  "Available on mobile",
                  "Picking a recipient straight from your contacts works on the iPhone or Android app. On web, just type their phone number below.",
                )
              }
              activeOpacity={0.85}
            >
              <Ionicons name="people-outline" size={20} color={Colors.light.textSecondary} />
              <View style={styles.chooseRecipientStubTextWrap}>
                <Text style={styles.chooseRecipientStubTitle}>Choose from contacts</Text>
                <Text style={styles.chooseRecipientStubSub}>Available on the iPhone & Android app</Text>
              </View>
              <Ionicons name="phone-portrait-outline" size={18} color={Colors.light.textSecondary} />
            </TouchableOpacity>
          )}

          {Platform.OS !== "web" && !showManualEntry && !recipientPhone && (
            <TouchableOpacity
              style={styles.manualToggle}
              onPress={() => setShowManualEntry(true)}
              activeOpacity={0.7}
            >
              <Text style={styles.manualToggleText}>Enter number manually</Text>
            </TouchableOpacity>
          )}

          {(showManualEntry || recipientPhone || Platform.OS === "web") && (
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Recipient's Phone *</Text>
              <View style={styles.phoneRow}>
                <Text style={styles.countryCode}>+1</Text>
                <TextInput
                  style={styles.input}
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
          {/* Recipient public-profile panel */}
          {profileLoading && (
            <View style={styles.profilePanel}>
              <ActivityIndicator size="small" color={Colors.primary} />
              <Text style={styles.profilePanelHint}>Looking up recipient…</Text>
            </View>
          )}
          {!profileLoading && recipientProfile?.exists && (
            <View style={styles.profilePanel}>
              <View style={styles.profilePanelHeader}>
                <Ionicons name="sparkles" size={16} color={Colors.primary} />
                <Text style={styles.profilePanelTitle}>
                  {recipientProfile.name ? `${recipientProfile.name}'s preferences` : "Recipient's preferences"}
                </Text>
              </View>

              {recipientProfile.allergies && recipientProfile.allergies.length > 0 && (
                <View style={styles.profileSection}>
                  <View style={styles.profileSectionLabel}>
                    <Ionicons name="warning" size={13} color={Colors.error} />
                    <Text style={[styles.profileSectionLabelText, { color: Colors.error }]}>Allergies — please avoid</Text>
                  </View>
                  <View style={styles.profileChipRow}>
                    {recipientProfile.allergies.map((a) => (
                      <View key={a} style={[styles.profileChip, styles.profileChipDanger]}>
                        <Text style={[styles.profileChipText, { color: Colors.error }]}>{a.replace(/_/g, " ")}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {recipientProfile.dietaryPreferences && recipientProfile.dietaryPreferences.length > 0 && (
                <View style={styles.profileSection}>
                  <Text style={styles.profileSectionLabelText}>Dietary preferences</Text>
                  <View style={styles.profileChipRow}>
                    {recipientProfile.dietaryPreferences.map((d) => (
                      <View key={d} style={styles.profileChip}>
                        <Text style={styles.profileChipText}>{d}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {(() => {
                // Prioritize favorite menu items from the current cart restaurant
                const items = recipientProfile.favoriteMenuItems || [];
                const sortedItems = cartRestaurantId
                  ? [...items].sort((a, b) => {
                      const aHere = a.restaurantId === cartRestaurantId ? 0 : 1;
                      const bHere = b.restaurantId === cartRestaurantId ? 0 : 1;
                      return aHere - bHere;
                    })
                  : items;
                return sortedItems.length > 0 && (
                  <View style={styles.profileSection}>
                    <Text style={styles.profileSectionLabelText}>★ Favorite dishes{cartRestaurantId ? " (from this menu first)" : ""}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 4 }}>
                      {sortedItems.map((m) => {
                        const here = m.restaurantId === cartRestaurantId;
                        return (
                          <TouchableOpacity
                            key={m.id}
                            style={[styles.favCard, here && styles.favCardHighlight]}
                            onPress={() => router.push({ pathname: "/item/[id]", params: { id: m.id, restaurantId: m.restaurantId } })}
                            activeOpacity={0.85}
                          >
                            {here && <View style={styles.favCardBadge}><Text style={styles.favCardBadgeText}>On menu</Text></View>}
                            {m.photo && <Image source={{ uri: m.photo }} style={styles.favCardImg} />}
                            <Text style={styles.favCardTitle} numberOfLines={1}>{m.name}</Text>
                            <Text style={styles.favCardSub}>${m.price.toFixed(2)}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>
                );
              })()}

              {recipientProfile.favoriteRestaurants && recipientProfile.favoriteRestaurants.length > 0 && (
                <View style={styles.profileSection}>
                  <View style={styles.favRestaurantsHeader}>
                    <Text style={styles.profileSectionLabelText}>★ Favorite restaurants</Text>
                    <TouchableOpacity
                      onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: recipientProfile.favoriteRestaurants![0].id } })}
                      style={styles.browseFavBtn}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.browseFavBtnText}>Browse</Text>
                      <Ionicons name="chevron-forward" size={14} color={Colors.primary} />
                    </TouchableOpacity>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 4 }}>
                    {recipientProfile.favoriteRestaurants.map((r) => (
                      <TouchableOpacity
                        key={r.id}
                        style={styles.favCard}
                        onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: r.id } })}
                        activeOpacity={0.85}
                      >
                        {r.photos?.[0] && <Image source={{ uri: r.photos[0] }} style={styles.favCardImg} />}
                        <Text style={styles.favCardTitle} numberOfLines={1}>{r.name}</Text>
                        <Text style={styles.favCardSub} numberOfLines={1}>{r.cuisineType || ""}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}

              {recipientProfile.sharingEnabled === false && (
                <Text style={styles.profilePanelHint}>
                  This person hasn't shared their favorites or preferences publicly. Pick something thoughtful!
                </Text>
              )}

              {recipientProfile.sharingEnabled === true &&
                (!recipientProfile.favoriteRestaurants?.length &&
                 !recipientProfile.favoriteMenuItems?.length &&
                 !recipientProfile.dietaryPreferences?.length &&
                 !recipientProfile.allergies?.length) && (
                <Text style={styles.profilePanelHint}>
                  This person hasn't added any favorites yet. Pick something thoughtful!
                </Text>
              )}
            </View>
          )}
          {!profileLoading && recipientProfile && !recipientProfile.exists && recipientPhone.replace(/\D/g, "").length === 10 && (
            <View style={styles.profilePanel}>
              <Text style={styles.profilePanelHint}>
                They're not on Giftly yet — we'll text them an invite when you send the gift.
              </Text>
            </View>
          )}

          {/* Birthday-scheduled delivery toggle. Only shown when the recipient
              has shared their birthday on their public profile. */}
          {nextBirthday && birthdayLabel && (
            <TouchableOpacity
              style={[styles.birthdayCard, scheduleForBirthday && styles.birthdayCardActive]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setScheduleForBirthday((v) => !v);
              }}
              activeOpacity={0.85}
            >
              <View style={styles.birthdayIconWrap}>
                <Ionicons name="gift" size={18} color={Colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.birthdayTitle}>Deliver on their birthday</Text>
                <Text style={styles.birthdaySub}>
                  {scheduleForBirthday
                    ? `Held until ${birthdayLabel} — they'll be notified that morning`
                    : `Their birthday is ${birthdayLabel}`}
                </Text>
              </View>
              <View
                style={[styles.birthdayToggle, scheduleForBirthday && styles.birthdayToggleOn]}
              >
                <View
                  style={[
                    styles.birthdayKnob,
                    scheduleForBirthday && styles.birthdayKnobOn,
                  ]}
                />
              </View>
            </TouchableOpacity>
          )}

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Recipient's Name (optional)</Text>
            <TextInput
              style={[styles.input, styles.inputFull]}
              value={recipientName}
              onChangeText={setRecipientName}
              placeholder="Their first name"
              placeholderTextColor={Colors.light.textMuted}
              autoCapitalize="words"
            />
          </View>
        </View>

        {/* Smart recommendation card */}
        {(() => {
          if (recommendationDismissed) return null;
          if (!recommendation?.item || !recommendation.reasons) return null;
          const reason = buildRecommendationReason(
            recommendation.reasons.matchedTags,
            recommendation.reasons.isFavorite,
            recommendation.reasons.recipientName,
          );
          if (!reason) return null;
          const item = recommendation.item;
          const alreadyInCart = cart.some((i) => i.menuItemId === item.id);
          return (
            <View style={styles.recSectionWrap}>
              <View style={styles.recCard}>
                <View style={styles.recCardHeaderRow}>
                  <View style={styles.recBadge}>
                    <Ionicons name="sparkles" size={12} color="#fff" />
                    <Text style={styles.recBadgeText}>Recommended</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      Haptics.selectionAsync();
                      setRecommendationDismissed(true);
                    }}
                    hitSlop={10}
                    style={styles.recDismiss}
                  >
                    <Ionicons name="close" size={18} color={Colors.light.textSecondary} />
                  </TouchableOpacity>
                </View>
                <View style={styles.recBody}>
                  {item.photo ? (
                    <Image source={{ uri: item.photo }} style={styles.recImg} resizeMode="cover" />
                  ) : (
                    <View style={[styles.recImg, styles.recImgFallback]}>
                      <Ionicons name="restaurant" size={20} color={Colors.primary} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.recName} numberOfLines={1}>{item.name}</Text>
                    <Text style={styles.recPrice}>${item.price.toFixed(2)}</Text>
                    <Text style={styles.recReason} numberOfLines={3}>
                      We recommend the {item.name} — {reason}
                    </Text>
                  </View>
                </View>
                {alreadyInCart ? (
                  <View style={[styles.recAddBtn, styles.recInCart]}>
                    <Ionicons name="checkmark-circle" size={18} color={Colors.primary} />
                    <Text style={[styles.recAddBtnText, { color: Colors.primary }]}>In your gift</Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.recAddBtn}
                    onPress={() => {
                      // Guard against any stale recommendation slipping through
                      // — only add when the recommended item belongs to the
                      // restaurant the gift cart is currently anchored to.
                      if (!cartRestaurantId || item.restaurantId !== cartRestaurantId) return;
                      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                      addToCart(
                        {
                          menuItemId: item.id,
                          name: item.name,
                          price: item.price,
                          quantity: 1,
                          photo: item.photo || undefined,
                        },
                        cartRestaurantId,
                      );
                    }}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="add-circle" size={18} color="#fff" />
                    <Text style={styles.recAddBtnText}>Add to gift</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })()}

        {/* Occasion */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Occasion</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingRight: 20 }}
          >
            {OCCASIONS.map((o) => (
              <TouchableOpacity
                key={o}
                style={[styles.occasionPill, occasion === o && styles.occasionPillActive]}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setOccasion(o === occasion ? "" : o);
                }}
              >
                <Text style={[styles.occasionText, occasion === o && styles.occasionTextActive]}>{o}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Wrap your gift — cover art, handwritten note, voice memo */}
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

        {giftMode === "group" && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Funding target</Text>
            <Text style={styles.groupTargetHint}>
              How much do you want to collect from the group? Defaults to the item total — adjust if you want to pad it.
            </Text>
            <View style={styles.groupTargetRow}>
              <Text style={styles.groupTargetCurrency}>$</Text>
              <TextInput
                style={styles.groupTargetInput}
                value={groupTarget}
                onChangeText={(t) => setGroupTarget(t.replace(/[^0-9.]/g, ""))}
                placeholder={total.toFixed(2)}
                placeholderTextColor={Colors.light.textMuted}
                keyboardType="decimal-pad"
              />
            </View>
            <Text style={styles.groupTargetHint}>
              Heads-up: contributions are non-refundable in v1, even if the pool is cancelled.
            </Text>
          </View>
        )}

        {/* Price breakdown */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Summary</Text>
          <View style={styles.priceCard}>
            <View style={styles.priceRow}>
              <Text style={styles.priceLabel}>Items subtotal</Text>
              <Text style={styles.priceValue}>${subtotal.toFixed(2)}</Text>
            </View>
            <View style={styles.priceRow}>
              <Text style={styles.priceLabel}>Convenience fee (10%)</Text>
              <Text style={styles.priceValue}>${fee.toFixed(2)}</Text>
            </View>
            <View style={[styles.priceRow, styles.priceTotalRow]}>
              <Text style={styles.priceTotal}>Total</Text>
              <Text style={styles.priceTotalValue}>${total.toFixed(2)}</Text>
            </View>
          </View>
        </View>

        {/* Last-second recipient hint just above the CTA so the sender sees
            their dietary preferences/allergies right before paying. Only
            render the wrapper when there's actually a sentence to show, so
            we don't leave blank padding when the recipient has nothing
            shared. */}
        {recipientProfile && buildHintSentence(recipientProfile, recipientName) && (
          <View style={styles.hintWrap}>
            <RecipientHintCard profile={recipientProfile} recipientName={recipientName} />
          </View>
        )}

        <View style={{ height: ctaHeight + 16 }} />
      </ScrollView>

      {/* CTA */}
      <View
        onLayout={(e) => setCtaHeight(e.nativeEvent.layout.height)}
        style={[styles.cta, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 16) }]}
      >
        <TouchableOpacity
          style={styles.ctaBtn}
          onPress={giftMode === "group" ? handleStartGroup : handleCheckout}
          disabled={loading}
          activeOpacity={0.9}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : giftMode === "group" ? (
            <>
              <Ionicons name="people" size={20} color="#fff" />
              <Text style={styles.ctaBtnText}>Start Group Gift</Text>
            </>
          ) : (
            <>
              <Ionicons name="card-outline" size={20} color="#fff" />
              <Text style={styles.ctaBtnText}>Proceed to Payment · ${total.toFixed(2)}</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      <ContactsPicker
        visible={showContacts}
        onClose={() => setShowContacts(false)}
        onSelect={(name, phone) => {
          setRecipientName(name);
          setRecipientPhone(phone);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hintWrap: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 12,
  },
  birthdayCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
    marginTop: 14,
  },
  birthdayCardActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + "10",
  },
  birthdayIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.primary + "1A",
  },
  birthdayTitle: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  birthdaySub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  birthdayToggle: {
    width: 44,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.light.border,
    padding: 3,
    justifyContent: "center",
  },
  birthdayToggleOn: {
    backgroundColor: Colors.primary,
  },
  birthdayKnob: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#fff",
  },
  birthdayKnobOn: {
    transform: [{ translateX: 18 }],
  },
  container: { flex: 1, backgroundColor: Colors.light.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 12,
  },
  backBtn: { padding: 4 },
  headerTitle: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  restaurantBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.primary + "12",
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  restaurantBannerText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  section: {
    paddingHorizontal: 20,
    paddingVertical: 20,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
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
  contactsBtnFull: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.primary + "12",
    borderWidth: 1,
    borderColor: Colors.primary + "33",
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 14,
    marginBottom: 16,
  },
  contactsBtnFullText: {
    flex: 1,
    fontSize: 15,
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
    marginTop: 14,
    marginBottom: 6,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 3,
  },
  chooseRecipientBtnDisabled: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderStyle: "dashed",
    borderRadius: 14,
    paddingHorizontal: 18,
    paddingVertical: 14,
    marginTop: 14,
    marginBottom: 6,
  },
  chooseRecipientStubTextWrap: {
    flex: 1,
  },
  chooseRecipientStubTitle: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  chooseRecipientStubSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginTop: 2,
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
    marginBottom: 6,
  },
  manualToggleText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
    textDecorationLine: "underline",
  },
  cartItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  cartItemImage: {
    width: 52,
    height: 52,
    borderRadius: 10,
  },
  cartItemName: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
    marginBottom: 4,
  },
  cartItemPrice: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  qtyControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  qtyBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  qtyValue: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    minWidth: 20,
    textAlign: "center",
  },
  addMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: 12,
  },
  addMoreText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  inputGroup: { marginBottom: 12 },
  inputLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
    marginBottom: 8,
    textTransform: "uppercase",
    letterSpacing: 0.5,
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
  input: {
    flex: 1,
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  inputFull: {
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    height: 52,
    flex: undefined,
    width: "100%",
  },
  occasionPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
  },
  occasionPillActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  occasionText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  occasionTextActive: { color: "#fff" },
  messageInput: {
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 16,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.light.text,
    height: 120,
    lineHeight: 22,
  },
  charCount: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    textAlign: "right",
    marginTop: 6,
  },
  priceCard: {
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 10,
  },
  priceRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  priceLabel: { fontSize: 15, fontFamily: "Inter_400Regular", color: Colors.light.textSecondary },
  priceValue: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  priceTotalRow: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingTop: 12,
    marginTop: 2,
  },
  priceTotal: { fontSize: 17, fontFamily: "Inter_700Bold", color: Colors.light.text },
  priceTotalValue: { fontSize: 20, fontFamily: "Inter_700Bold", color: Colors.primary },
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
  ctaBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  ctaBtnText: { fontSize: 17, fontFamily: "Inter_700Bold", color: "#fff" },
  modeToggleWrap: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 4,
  },
  modeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
  },
  modeChipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  modeChipText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
  },
  modeChipTextActive: { color: "#fff" },
  groupTargetRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    height: 52,
    gap: 6,
    marginVertical: 10,
  },
  groupTargetCurrency: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  groupTargetInput: {
    flex: 1,
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  groupTargetHint: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    lineHeight: 17,
  },
  profilePanel: {
    backgroundColor: Colors.primary + "0D",
    borderWidth: 1,
    borderColor: Colors.primary + "33",
    borderRadius: 14,
    padding: 14,
    marginTop: 6,
    marginBottom: 14,
    gap: 10,
  },
  profilePanelHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  profilePanelTitle: {
    fontSize: 14, fontFamily: "Inter_700Bold", color: Colors.primary,
  },
  profilePanelHint: {
    fontSize: 12, fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary, lineHeight: 17,
  },
  profileSection: { gap: 6 },
  profileSectionLabel: { flexDirection: "row", alignItems: "center", gap: 5 },
  profileSectionLabelText: {
    fontSize: 12, fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary, textTransform: "uppercase", letterSpacing: 0.4,
  },
  profileChipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  profileChip: {
    backgroundColor: "#fff",
    borderWidth: 1, borderColor: Colors.light.border,
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12,
  },
  profileChipDanger: { borderColor: Colors.error + "55", backgroundColor: Colors.error + "10" },
  profileChipText: {
    fontSize: 12, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary,
    textTransform: "capitalize",
  },
  favCard: {
    width: 130,
    backgroundColor: "#fff",
    borderRadius: 12,
    borderWidth: 1, borderColor: Colors.light.border,
    padding: 8,
  },
  favCardHighlight: { borderColor: Colors.primary, borderWidth: 2 },
  favCardBadge: {
    position: "absolute", top: 6, right: 6, zIndex: 2,
    backgroundColor: Colors.primary, borderRadius: 8,
    paddingHorizontal: 6, paddingVertical: 2,
  },
  favCardBadgeText: { color: "#fff", fontSize: 9, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.4 },
  favCardImg: { width: "100%", height: 70, borderRadius: 8, marginBottom: 6 },
  favCardTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  favCardSub: { fontSize: 11, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, marginTop: 2 },
  favRestaurantsHeader: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
  },
  browseFavBtn: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 4, paddingHorizontal: 6 },
  browseFavBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold", color: Colors.primary },
  recSectionWrap: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 4,
  },
  recCard: {
    backgroundColor: "#fff",
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Colors.primary + "55",
    padding: 14,
    gap: 12,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 2,
  },
  recCardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  recBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  recBadgeText: {
    color: "#fff",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  recDismiss: { padding: 2 },
  recBody: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
  },
  recImg: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
  },
  recImgFallback: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  recName: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  recPrice: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
    marginTop: 2,
  },
  recReason: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    lineHeight: 17,
    marginTop: 4,
  },
  recAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 11,
  },
  recInCart: {
    backgroundColor: Colors.primary + "15",
  },
  recAddBtnText: {
    color: "#fff",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingTop: 80 },
  emptyTitle: { fontSize: 22, fontFamily: "Inter_700Bold", color: Colors.light.text },
  emptySubtitle: { fontSize: 15, fontFamily: "Inter_400Regular", color: Colors.light.textSecondary },
  browseBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 28,
    marginTop: 8,
  },
  browseBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
});
