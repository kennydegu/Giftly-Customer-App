import React, { useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  Platform, Alert, ActivityIndicator,
} from "react-native";
import { router, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

const DIETARY_OPTIONS = [
  { value: "vegetarian", label: "Vegetarian" },
  { value: "vegan", label: "Vegan" },
  { value: "pescatarian", label: "Pescatarian" },
  { value: "halal", label: "Halal" },
  { value: "kosher", label: "Kosher" },
  { value: "gluten-free", label: "Gluten-free" },
  { value: "dairy-free", label: "Dairy-free" },
  { value: "keto", label: "Keto" },
  { value: "low-carb", label: "Low-carb" },
  { value: "none", label: "No restrictions" },
];

const ALLERGY_OPTIONS = [
  { value: "peanuts", label: "Peanuts" },
  { value: "tree_nuts", label: "Tree nuts" },
  { value: "shellfish", label: "Shellfish" },
  { value: "dairy", label: "Dairy" },
  { value: "eggs", label: "Eggs" },
  { value: "soy", label: "Soy" },
  { value: "wheat", label: "Wheat" },
  { value: "sesame", label: "Sesame" },
  { value: "fish", label: "Fish" },
];

const GENDERS = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "non_binary", label: "Non-binary" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
];

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

type BadgeVariant = "shared" | "private" | "conditional-on" | "conditional-off" | "mixed";
type IoniconName = React.ComponentProps<typeof Ionicons>["name"];
type FocusKey = "location" | "dietary" | "allergies" | "favorites" | "birthday" | "giftHistory";

const BADGE_CONFIG: Record<
  BadgeVariant,
  { icon: IoniconName; label: string; bg: string; fg: string; border: string; explainer: string }
> = {
  shared: {
    icon: "earth",
    label: "Shared with gift-givers",
    bg: Colors.primary + "15",
    fg: Colors.primary,
    border: Colors.primary + "40",
    explainer:
      "Anyone sending you a Giftly gift can see this. We use it so they know who they're gifting to.",
  },
  "conditional-on": {
    icon: "earth",
    label: "Shared (sharing is ON)",
    bg: Colors.primary + "15",
    fg: Colors.primary,
    border: Colors.primary + "40",
    explainer:
      "Visible to gift-givers right now. Tap to manage this in Privacy & Sharing.",
  },
  "conditional-off": {
    icon: "lock-closed",
    label: "Hidden (sharing is OFF)",
    bg: Colors.light.surface,
    fg: Colors.light.textSecondary,
    border: Colors.light.border,
    explainer:
      "Hidden from gift-givers. Tap to change this in Privacy & Sharing.",
  },
  private: {
    icon: "lock-closed",
    label: "Private — only you",
    bg: Colors.light.surface,
    fg: Colors.light.textSecondary,
    border: Colors.light.border,
    explainer:
      "This is never shared with gift-givers. We only use it for your own account, sign-in, or notifications.",
  },
  mixed: {
    icon: "information-circle",
    label: "Mixed visibility",
    bg: Colors.accent + "15",
    fg: Colors.accent,
    border: Colors.accent + "40",
    explainer:
      "Some items in this section are shared with gift-givers and some are private. Each row shows its own visibility.",
  },
};

function VisibilityBadge({ variant, focusKey }: { variant: BadgeVariant; focusKey?: FocusKey }) {
  const c = BADGE_CONFIG[variant];
  const isConditional = variant === "conditional-on" || variant === "conditional-off";
  const handlePress = () => {
    if (isConditional && focusKey) {
      Haptics.selectionAsync();
      router.push({ pathname: "/privacy-sharing", params: { focus: focusKey } });
    } else {
      Alert.alert(c.label, c.explainer);
    }
  };
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={
        isConditional && focusKey
          ? `${c.label}. Tap to change in Privacy & Sharing.`
          : `${c.label}. Tap for details.`
      }
      activeOpacity={0.7}
      onPress={handlePress}
      style={[styles.badge, { backgroundColor: c.bg, borderColor: c.border }]}
      hitSlop={6}
    >
      <Ionicons name={c.icon} size={11} color={c.fg} />
      <Text style={[styles.badgeText, { color: c.fg }]}>{c.label}</Text>
      <Ionicons
        name={isConditional && focusKey ? "chevron-forward" : "information-circle-outline"}
        size={11}
        color={c.fg}
      />
    </TouchableOpacity>
  );
}

function SectionHeader({ label, badge, focusKey }: { label: string; badge?: BadgeVariant; focusKey?: FocusKey }) {
  return (
    <View style={styles.sectionHeaderRow}>
      <Text style={styles.sectionLabel}>{label}</Text>
      {badge && <VisibilityBadge variant={badge} focusKey={focusKey} />}
    </View>
  );
}

type UpdateUserPayload = {
  email: string | null;
  country: string | null;
  city: string | null;
  gender: string | null;
  birthday: string | null;
  dietaryPreferences: string[];
  allergies: string[];
  name?: string;
};

export default function AccountDetailsScreen() {
  const insets = useSafeAreaInsets();
  const { user, updateUser } = useApp();
  const topPad = insets.top + (Platform.OS === "web" ? 67 : 12);

  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [country, setCountry] = useState(user?.country || "");
  const [city, setCity] = useState(user?.city || "");
  const [gender, setGender] = useState<string>(user?.gender || "");
  const [birthday, setBirthday] = useState(user?.birthday || "");
  const [dietary, setDietary] = useState<string[]>(user?.dietaryPreferences || []);
  const [allergies, setAllergies] = useState<string[]>(user?.allergies || []);
  const [otherAllergy, setOtherAllergy] = useState("");
  const [saving, setSaving] = useState(false);

  // Effective visibility derived from the saved user state. Privacy lives on
  // its own screen now — these are read-only here so badges stay accurate.
  const masterOn = user?.favoritesVisible !== false;
  const effLocation = masterOn && user?.shareLocation !== false;
  const effDietary = masterOn && user?.shareDietary !== false;
  const effAllergies = masterOn && user?.shareAllergies !== false;
  const effBirthday = masterOn && user?.shareBirthday === true;

  useEffect(() => {
    // Compute "other" allergies (anything not in the canonical list)
    const known = new Set(ALLERGY_OPTIONS.map((a) => a.value));
    const others = (user?.allergies || []).filter((a) => !known.has(a));
    if (others.length) setOtherAllergy(others.join(", "));
  }, [user]);

  if (!user) {
    return (
      <View style={[styles.container, { paddingTop: topPad + 40 }]}>
        <Text style={styles.empty}>Please sign in to edit your account.</Text>
      </View>
    );
  }

  const toggle = (list: string[], setList: (v: string[]) => void, value: string) => {
    Haptics.selectionAsync();
    if (list.includes(value)) setList(list.filter((v) => v !== value));
    else setList([...list, value]);
  };

  const validateBirthday = () => {
    if (!birthday) return true;
    return /^\d{4}-\d{2}-\d{2}$/.test(birthday.trim());
  };

  const handleSave = async () => {
    if (!validateBirthday()) {
      Alert.alert("Invalid birthday", "Please use YYYY-MM-DD format (e.g. 1995-04-23).");
      return;
    }

    const knownAllergies = new Set(ALLERGY_OPTIONS.map((a) => a.value));
    const baseAllergies = allergies.filter((a) => knownAllergies.has(a));
    const customAllergies = otherAllergy
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const finalAllergies = Array.from(new Set([...baseAllergies, ...customAllergies]));

    setSaving(true);
    try {
      const payload: UpdateUserPayload = {
        email: email.trim() || null,
        country: country.trim() || null,
        city: city.trim() || null,
        gender: gender || null,
        birthday: birthday.trim() || null,
        dietaryPreferences: dietary,
        allergies: finalAllergies,
      };
      const trimmedName = name.trim();
      if (trimmedName) payload.name = trimmedName;
      await updateUser(payload);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert("Saved", "Your account details are up to date.");
      router.back();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Please try again.";
      Alert.alert("Couldn't save", message);
    } finally {
      setSaving(false);
    }
  };

  const sharingHint = "Manage in Privacy & Sharing";

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topPad }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <Ionicons name="chevron-back" size={26} color={Colors.light.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Account Details</Text>
        <TouchableOpacity
          onPress={() => router.push("/privacy-sharing")}
          style={styles.headerActionBtn}
          activeOpacity={0.7}
          hitSlop={8}
        >
          <Ionicons name="lock-closed-outline" size={20} color={Colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 120 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Basic info */}
        <SectionHeader label="Basic info" badge="mixed" />
        <View style={styles.card}>
          <Field label="Name" badge="shared">
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="Your name"
              placeholderTextColor={Colors.light.textMuted}
            />
          </Field>
          <Field label="Email" badge="private">
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={Colors.light.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </Field>
          <Field label="Phone (used to sign in)" badge="private">
            <View style={styles.phoneRow}>
              <Text style={styles.readonly}>{user.phone}</Text>
              <TouchableOpacity
                onPress={() => {
                  Alert.alert(
                    "Verify a new number",
                    "Sign out and sign in again with the new phone number. Your account will move once you verify the OTP sent to the new number.",
                    [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Continue",
                        onPress: () => router.push({ pathname: "/(auth)/login", params: { changeNumber: "1" } }),
                      },
                    ],
                  );
                }}
                style={styles.verifyLink}
                activeOpacity={0.7}
              >
                <Ionicons name="shield-checkmark-outline" size={14} color={Colors.primary} />
                <Text style={styles.verifyLinkText}>Verify new number</Text>
              </TouchableOpacity>
            </View>
          </Field>
        </View>

        {/* Location */}
        <SectionHeader
          label="Location"
          badge={effLocation ? "conditional-on" : "conditional-off"}
          focusKey="location"
        />
        <View style={styles.card}>
          <Field
            label="City"
            badge={effLocation ? "conditional-on" : "conditional-off"}
            focusKey="location"
          >
            <TextInput
              style={styles.input}
              value={city}
              onChangeText={setCity}
              placeholder="e.g. Austin"
              placeholderTextColor={Colors.light.textMuted}
            />
          </Field>
          <Field
            label="Country"
            badge={effLocation ? "conditional-on" : "conditional-off"}
            focusKey="location"
          >
            <TextInput
              style={styles.input}
              value={country}
              onChangeText={setCountry}
              placeholder="e.g. United States"
              placeholderTextColor={Colors.light.textMuted}
            />
          </Field>
        </View>

        {/* Personal */}
        <SectionHeader label="Personal" badge="mixed" />
        <View style={styles.card}>
          <Field label="Gender" badge="private">
            <View style={styles.chipRow}>
              {GENDERS.map((g) => (
                <Chip
                  key={g.value}
                  label={g.label}
                  active={gender === g.value}
                  onPress={() => { Haptics.selectionAsync(); setGender(gender === g.value ? "" : g.value); }}
                />
              ))}
            </View>
          </Field>
          <Field
            label="Birthday (optional)"
            badge={effBirthday ? "conditional-on" : "conditional-off"}
            focusKey="birthday"
          >
            <TextInput
              style={styles.input}
              value={birthday}
              onChangeText={setBirthday}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={Colors.light.textMuted}
              maxLength={10}
            />
            <Text style={styles.helper}>
              We'll use this to suggest birthday gift ideas. Only the month & day
              can be shared with gift-givers, never the year.
            </Text>
          </Field>
        </View>

        {/* Dietary */}
        <SectionHeader
          label="Dietary preferences"
          badge={effDietary ? "conditional-on" : "conditional-off"}
          focusKey="dietary"
        />
        <View style={styles.card}>
          <Text style={styles.helper}>
            {effDietary
              ? "Gift-givers can see this so they don't pick something you can't enjoy."
              : `Hidden from gift-givers. ${sharingHint}.`}
          </Text>
          <View style={[styles.chipRow, { marginTop: 10 }]}>
            {DIETARY_OPTIONS.map((d) => (
              <Chip
                key={d.value}
                label={d.label}
                active={dietary.includes(d.value)}
                onPress={() => toggle(dietary, setDietary, d.value)}
              />
            ))}
          </View>
        </View>

        {/* Allergies */}
        <SectionHeader
          label="Allergies"
          badge={effAllergies ? "conditional-on" : "conditional-off"}
          focusKey="allergies"
        />
        <View style={styles.card}>
          <Text style={styles.helper}>
            {effAllergies
              ? "Shared with gift-givers so they avoid anything unsafe."
              : `Hidden from gift-givers. ${sharingHint}.`}
          </Text>
          <View style={[styles.chipRow, { marginTop: 10 }]}>
            {ALLERGY_OPTIONS.map((a) => (
              <Chip
                key={a.value}
                label={a.label}
                active={allergies.includes(a.value)}
                onPress={() => toggle(allergies, setAllergies, a.value)}
              />
            ))}
          </View>
          <View style={{ marginTop: 14 }}>
            <Text style={styles.fieldLabel}>Other (comma-separated)</Text>
            <TextInput
              style={styles.input}
              value={otherAllergy}
              onChangeText={setOtherAllergy}
              placeholder="e.g. cilantro, MSG"
              placeholderTextColor={Colors.light.textMuted}
            />
          </View>
        </View>

        {/* Privacy hint footer */}
        <TouchableOpacity
          style={styles.privacyHintCard}
          onPress={() => router.push("/privacy-sharing")}
          activeOpacity={0.85}
        >
          <Ionicons name="lock-closed-outline" size={20} color={Colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.privacyHintTitle}>Manage what gift-givers can see</Text>
            <Text style={styles.privacyHintSub}>
              Sharing toggles for each category live in Privacy & Sharing.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.primary} />
        </TouchableOpacity>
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

function Field({
  label,
  badge,
  focusKey,
  children,
}: {
  label: string;
  badge?: BadgeVariant;
  focusKey?: FocusKey;
  children: React.ReactNode;
}) {
  return (
    <View style={{ marginBottom: 14 }}>
      <View style={styles.fieldLabelRow}>
        <Text style={styles.fieldLabel}>{label}</Text>
        {badge && <VisibilityBadge variant={badge} focusKey={focusKey} />}
      </View>
      {children}
    </View>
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
  headerActionBtn: { padding: 6 },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold", color: Colors.light.text },
  sectionLabel: {
    fontSize: 12, fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted, letterSpacing: 0.5, textTransform: "uppercase",
  },
  sectionHeaderRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    gap: 8, marginTop: 22, marginBottom: 10, marginLeft: 4, marginRight: 4,
  },
  fieldLabelRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    gap: 8, marginBottom: 6,
  },
  badge: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 7, paddingVertical: 3,
    borderRadius: 999, borderWidth: 1,
  },
  badgeText: {
    fontSize: 10, fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.2,
  },
  card: {
    backgroundColor: Colors.light.card, borderRadius: 18,
    borderWidth: 1, borderColor: Colors.light.border,
    padding: 16,
  },
  fieldLabel: {
    fontSize: 13, fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
  },
  input: {
    backgroundColor: Colors.light.surface, borderRadius: 12,
    borderWidth: 1, borderColor: Colors.light.border,
    paddingHorizontal: 14, height: 46,
    fontSize: 15, fontFamily: "Inter_500Medium", color: Colors.light.text,
  },
  readonly: {
    fontSize: 15, fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary, paddingVertical: 12,
  },
  helper: {
    fontSize: 12, fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted, marginTop: 6, lineHeight: 17,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18,
    borderWidth: 1, borderColor: Colors.light.border, backgroundColor: Colors.light.surface,
  },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontSize: 13, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary },
  chipTextActive: { color: "#fff" },
  phoneRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  verifyLink: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 6, paddingHorizontal: 8 },
  verifyLinkText: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: Colors.primary },
  privacyHintCard: {
    flexDirection: "row", alignItems: "center", gap: 12,
    backgroundColor: Colors.primary + "10",
    borderWidth: 1, borderColor: Colors.primary + "30",
    borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14,
    marginTop: 24,
  },
  privacyHintTitle: {
    fontSize: 14, fontFamily: "Inter_600SemiBold", color: Colors.light.text,
  },
  privacyHintSub: {
    fontSize: 12, fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary, marginTop: 2,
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
