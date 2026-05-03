import React, { useEffect, useRef, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Platform, Alert, ActivityIndicator, Switch, Animated,
} from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

type CategoryKey =
  | "location"
  | "dietary"
  | "allergies"
  | "favorites"
  | "birthday"
  | "giftHistory";

const CATEGORY_LABELS: Record<CategoryKey, string> = {
  location: "City & country",
  dietary: "Dietary preferences",
  allergies: "Allergies",
  favorites: "Favorite restaurants & dishes",
  birthday: "Birthday (month & day only)",
  giftHistory: "Gift history (count only)",
};

export default function PrivacySharingScreen() {
  const insets = useSafeAreaInsets();
  const { user, updateUser } = useApp();
  const params = useLocalSearchParams<{ focus?: string }>();
  const scrollRef = useRef<ScrollView>(null);
  const rowYRef = useRef<Partial<Record<CategoryKey, number>>>({});
  const togglesCardYRef = useRef<number>(0);
  const topPad = insets.top + (Platform.OS === "web" ? 67 : 12);

  const [favoritesVisible, setFavoritesVisible] = useState(user?.favoritesVisible !== false);
  const [shareLocation, setShareLocation] = useState(user?.shareLocation !== false);
  const [shareDietary, setShareDietary] = useState(user?.shareDietary !== false);
  const [shareAllergies, setShareAllergies] = useState(user?.shareAllergies !== false);
  const [shareFavorites, setShareFavorites] = useState(user?.shareFavorites !== false);
  // Sensitive: opt-in only.
  const [shareBirthday, setShareBirthday] = useState(user?.shareBirthday === true);
  const [shareGiftHistory, setShareGiftHistory] = useState(user?.shareGiftHistory === true);
  const [saving, setSaving] = useState(false);
  const [highlighted, setHighlighted] = useState<CategoryKey | null>(null);
  const flashAnim = useRef(new Animated.Value(0)).current;

  const setAllPerCategory = (v: boolean) => {
    setShareLocation(v);
    setShareDietary(v);
    setShareAllergies(v);
    setShareFavorites(v);
    setShareBirthday(v);
    setShareGiftHistory(v);
  };

  // Handle focus deep-link from Account Details badge taps. We wait for layout
  // to populate rowYRef, then scroll + flash the targeted row.
  useEffect(() => {
    const focus = params.focus as CategoryKey | undefined;
    if (!focus || !(focus in CATEGORY_LABELS)) return;
    const tryScroll = (attempt: number) => {
      const rowY = rowYRef.current[focus];
      if (rowY == null) {
        if (attempt < 12) setTimeout(() => tryScroll(attempt + 1), 60);
        return;
      }
      // rowY is relative to the toggles card; add the card's offset within
      // the ScrollView, plus its inner padding (16) so we land on the row.
      const absoluteY = togglesCardYRef.current + 16 + rowY;
      scrollRef.current?.scrollTo({ y: Math.max(0, absoluteY - 120), animated: true });
      setHighlighted(focus);
      flashAnim.setValue(1);
      Animated.timing(flashAnim, {
        toValue: 0,
        duration: 1600,
        delay: 300,
        useNativeDriver: false,
      }).start(() => setHighlighted(null));
    };
    // First attempt next tick so onLayout has a chance to fire.
    setTimeout(() => tryScroll(0), 50);
  }, [params.focus]);

  if (!user) {
    return (
      <View style={[styles.container, { paddingTop: topPad + 40 }]}>
        <Text style={styles.empty}>Please sign in to manage privacy.</Text>
      </View>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateUser({
        favoritesVisible,
        shareLocation,
        shareDietary,
        shareAllergies,
        shareFavorites,
        shareBirthday,
        shareGiftHistory,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert("Saved", "Your sharing preferences are up to date.");
      router.back();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Please try again.";
      Alert.alert("Couldn't save", message);
    } finally {
      setSaving(false);
    }
  };

  const flashBg = flashAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["rgba(232,68,42,0)", "rgba(232,68,42,0.18)"],
  });

  const onRowLayout = (key: CategoryKey, y: number) => {
    rowYRef.current[key] = y;
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topPad }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <Ionicons name="chevron-back" size={26} color={Colors.light.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Privacy & Sharing</Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 120 }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.intro}>
          Decide exactly what gift-givers see when they're picking out a gift for you.
          The master switch overrides everything below.
        </Text>

        {/* Master switch */}
        <View style={styles.card}>
          <View style={styles.toggleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.toggleLabel}>Share my profile with gift-givers</Text>
              <Text style={styles.helper}>
                When this is off, none of the categories below are shared — no
                matter what their individual toggles say.
              </Text>
            </View>
            <Switch
              value={favoritesVisible}
              onValueChange={(v) => { Haptics.selectionAsync(); setFavoritesVisible(v); }}
              trackColor={{ false: Colors.light.border, true: Colors.primary }}
              thumbColor="#fff"
            />
          </View>
        </View>

        {/* Customize bucket */}
        <View
          style={[styles.card, { marginTop: 16 }]}
          onLayout={(e) => { togglesCardYRef.current = e.nativeEvent.layout.y; }}
        >
          <View style={styles.bucketHeaderRow}>
            <Ionicons
              name={favoritesVisible ? "options" : "eye-off"}
              size={14}
              color={favoritesVisible ? Colors.primary : Colors.light.textSecondary}
            />
            <Text
              style={[
                styles.bucketHeader,
                { color: favoritesVisible ? Colors.primary : Colors.light.textSecondary },
              ]}
            >
              {favoritesVisible ? "Customize what gift-givers see" : "Hidden — master switch is OFF"}
            </Text>
          </View>

          <View style={[styles.quickActionsRow, !favoritesVisible && { opacity: 0.45 }]}>
            <TouchableOpacity
              onPress={() => { Haptics.selectionAsync(); setAllPerCategory(true); }}
              style={styles.quickActionBtn}
              activeOpacity={0.8}
              disabled={!favoritesVisible}
            >
              <Text style={styles.quickActionText}>Share all</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { Haptics.selectionAsync(); setAllPerCategory(false); }}
              style={styles.quickActionBtn}
              activeOpacity={0.8}
              disabled={!favoritesVisible}
            >
              <Text style={styles.quickActionText}>Hide all</Text>
            </TouchableOpacity>
          </View>

          <ToggleRow
            id="location"
            text={CATEGORY_LABELS.location}
            value={shareLocation}
            onChange={setShareLocation}
            disabled={!favoritesVisible}
            highlighted={highlighted === "location"}
            flashBg={flashBg}
            onLayoutY={onRowLayout}
          />
          <ToggleRow
            id="dietary"
            text={CATEGORY_LABELS.dietary}
            value={shareDietary}
            onChange={setShareDietary}
            disabled={!favoritesVisible}
            highlighted={highlighted === "dietary"}
            flashBg={flashBg}
            onLayoutY={onRowLayout}
          />
          <ToggleRow
            id="allergies"
            text={CATEGORY_LABELS.allergies}
            value={shareAllergies}
            onChange={setShareAllergies}
            disabled={!favoritesVisible}
            highlighted={highlighted === "allergies"}
            flashBg={flashBg}
            onLayoutY={onRowLayout}
          />
          <ToggleRow
            id="favorites"
            text={CATEGORY_LABELS.favorites}
            value={shareFavorites}
            onChange={setShareFavorites}
            disabled={!favoritesVisible}
            highlighted={highlighted === "favorites"}
            flashBg={flashBg}
            onLayoutY={onRowLayout}
          />
          <ToggleRow
            id="birthday"
            text={CATEGORY_LABELS.birthday}
            value={shareBirthday}
            onChange={setShareBirthday}
            disabled={!favoritesVisible}
            highlighted={highlighted === "birthday"}
            flashBg={flashBg}
            onLayoutY={onRowLayout}
          />
          <ToggleRow
            id="giftHistory"
            text={CATEGORY_LABELS.giftHistory}
            value={shareGiftHistory}
            onChange={setShareGiftHistory}
            disabled={!favoritesVisible}
            highlighted={highlighted === "giftHistory"}
            flashBg={flashBg}
            onLayoutY={onRowLayout}
          />
        </View>

        {/* Always shared */}
        <View style={[styles.card, { marginTop: 16 }]}>
          <View style={styles.bucketHeaderRow}>
            <Ionicons name="earth" size={14} color={Colors.primary} />
            <Text style={[styles.bucketHeader, { color: Colors.primary }]}>Always shared with gift-givers</Text>
          </View>
          <BucketItem text="Your display name" />
        </View>

        {/* Never shared */}
        <View style={[styles.card, { marginTop: 16 }]}>
          <View style={styles.bucketHeaderRow}>
            <Ionicons name="lock-closed" size={14} color={Colors.light.textSecondary} />
            <Text style={[styles.bucketHeader, { color: Colors.light.textSecondary }]}>
              Never shared — only you see these
            </Text>
          </View>
          <BucketItem text="Email address" muted />
          <BucketItem text="Phone number" muted />
          <BucketItem text="Birth year (only month & day can be shared above)" muted />
          <BucketItem text="Gender" muted />
          <BucketItem text="Saved payment methods" muted />
          <BucketItem text="Who sent you gifts (only the count can be shared)" muted />
          <BucketItem text="Push notification token" muted />
        </View>
      </ScrollView>

      {/* Save CTA */}
      <View style={[styles.cta, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 16) }]}>
        <TouchableOpacity style={styles.saveBtn} onPress={handleSave} disabled={saving} activeOpacity={0.9}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>Save Changes</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function BucketItem({ text, muted = false }: { text: string; muted?: boolean }) {
  return (
    <View style={styles.bucketItem}>
      <Ionicons
        name={muted ? "remove-circle-outline" : "checkmark-circle"}
        size={15}
        color={muted ? Colors.light.textMuted : Colors.primary}
      />
      <Text style={[styles.bucketItemText, muted && { color: Colors.light.textSecondary }]}>{text}</Text>
    </View>
  );
}

function ToggleRow({
  id,
  text,
  value,
  onChange,
  disabled = false,
  highlighted = false,
  flashBg,
  onLayoutY,
}: {
  id: CategoryKey;
  text: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  highlighted?: boolean;
  flashBg: Animated.AnimatedInterpolation<string>;
  onLayoutY: (id: CategoryKey, y: number) => void;
}) {
  const effectivelyOn = value && !disabled;
  return (
    <Animated.View
      onLayout={(e) => onLayoutY(id, e.nativeEvent.layout.y)}
      style={[
        styles.toggleItemRow,
        disabled && { opacity: 0.55 },
        highlighted && { backgroundColor: flashBg, borderRadius: 10, paddingHorizontal: 6, marginHorizontal: -6 },
      ]}
    >
      <View style={styles.toggleItemLabelWrap}>
        <Ionicons
          name={effectivelyOn ? "checkmark-circle" : "remove-circle-outline"}
          size={15}
          color={effectivelyOn ? Colors.primary : Colors.light.textMuted}
        />
        <Text
          style={[
            styles.bucketItemText,
            !effectivelyOn && { color: Colors.light.textSecondary },
          ]}
        >
          {text}
        </Text>
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={(v) => { Haptics.selectionAsync(); onChange(v); }}
        trackColor={{ false: Colors.light.border, true: Colors.primary }}
        thumbColor="#fff"
        style={Platform.OS === "ios" ? { transform: [{ scale: 0.85 }] } : undefined}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  empty: { textAlign: "center", color: Colors.light.textMuted, fontFamily: "Inter_400Regular" },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 12, paddingBottom: 12,
    borderBottomWidth: 1, borderBottomColor: Colors.light.border,
  },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold", color: Colors.light.text },
  intro: {
    fontSize: 13, fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary, lineHeight: 19,
    marginTop: 18, marginBottom: 14, marginHorizontal: 4,
  },
  card: {
    backgroundColor: Colors.light.card, borderRadius: 18,
    borderWidth: 1, borderColor: Colors.light.border,
    padding: 16,
  },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  toggleLabel: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: Colors.light.text, marginBottom: 2 },
  helper: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, marginTop: 6, lineHeight: 17 },
  bucketHeaderRow: {
    flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8,
  },
  bucketHeader: {
    fontSize: 12, fontFamily: "Inter_700Bold",
    letterSpacing: 0.3, textTransform: "uppercase",
  },
  quickActionsRow: {
    flexDirection: "row", gap: 8, marginBottom: 6, marginLeft: 2,
  },
  quickActionBtn: {
    paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: 999, borderWidth: 1,
    borderColor: Colors.primary + "40",
    backgroundColor: Colors.primary + "10",
  },
  quickActionText: {
    fontSize: 11, fontFamily: "Inter_600SemiBold",
    color: Colors.primary, letterSpacing: 0.2,
  },
  toggleItemRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingVertical: 6, paddingLeft: 2, gap: 12,
  },
  toggleItemLabelWrap: {
    flexDirection: "row", alignItems: "center", gap: 8, flex: 1,
  },
  bucketItem: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingVertical: 5, paddingLeft: 2,
  },
  bucketItemText: {
    fontSize: 14, fontFamily: "Inter_500Medium", color: Colors.light.text,
  },
  cta: {
    position: "absolute", left: 0, right: 0, bottom: 0,
    paddingHorizontal: 20, paddingTop: 14,
    backgroundColor: Colors.light.background,
    borderTopWidth: 1, borderTopColor: Colors.light.border,
  },
  saveBtn: {
    backgroundColor: Colors.primary, borderRadius: 14,
    paddingVertical: 16, alignItems: "center",
  },
  saveBtnText: { fontSize: 16, fontFamily: "Inter_700Bold", color: "#fff" },
});
