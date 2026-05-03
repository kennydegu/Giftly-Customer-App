import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { router, useLocalSearchParams, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";

const RECENT_KEY = "giftly_recent_locations";
const MAX_RECENT = 5;
const ZIP_RE = /^\d{5}(-\d{4})?$/;

interface RecentLocation {
  query: string;
  label: string;
  lat: number;
  lng: number;
  city?: string;
  state?: string;
  zip?: string;
}

export default function LocationSearchScreen() {
  const insets = useSafeAreaInsets();
  const { apiGet, setLastLocation } = useApp();
  const params = useLocalSearchParams<{ prefill?: string }>();
  const [query, setQuery] = useState(params.prefill ? String(params.prefill) : "");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<RecentLocation[]>([]);

  useEffect(() => {
    AsyncStorage.getItem(RECENT_KEY)
      .then((raw) => {
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw) as RecentLocation[];
          if (Array.isArray(parsed)) setRecent(parsed.slice(0, MAX_RECENT));
        } catch {}
      })
      .catch(() => {});
  }, []);

  const persistRecent = async (loc: RecentLocation) => {
    const next = [loc, ...recent.filter((r) => r.query.toLowerCase() !== loc.query.toLowerCase())].slice(
      0,
      MAX_RECENT,
    );
    setRecent(next);
    try {
      await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {}
  };

  const goToNearby = (loc: RecentLocation) => {
    setLastLocation({ label: loc.label, lat: loc.lat, lng: loc.lng });
    router.replace({
      pathname: "/nearby",
      params: {
        lat: String(loc.lat),
        lng: String(loc.lng),
        label: loc.label,
        query: loc.query,
      },
    });
  };

  const validate = (q: string): string | null => {
    const trimmed = q.trim();
    if (!trimmed) return "Enter a US city or ZIP code";
    // Pure digits but not a valid ZIP
    if (/^\d+$/.test(trimmed) && !ZIP_RE.test(trimmed)) {
      return "ZIP codes must be 5 digits (or 5+4)";
    }
    return null;
  };

  const onSearch = async () => {
    const validationErr = validate(query);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    setLoading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const result = await apiGet(`/geocode?q=${encodeURIComponent(query.trim())}`);
      const label =
        result.city && result.state
          ? `${result.city}, ${result.state}`
          : result.matchedAddress || query.trim();
      const loc: RecentLocation = {
        query: query.trim(),
        label,
        lat: result.lat,
        lng: result.lng,
        city: result.city,
        state: result.state,
        zip: result.zip,
      };
      await persistRecent(loc);
      goToNearby(loc);
    } catch (e: any) {
      const msg = e?.message?.includes("404")
        ? "Couldn't find that location. Try a US city (e.g. Austin, TX) or 5-digit ZIP."
        : "Something went wrong. Please try again.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const clearRecent = async () => {
    setRecent([]);
    try {
      await AsyncStorage.removeItem(RECENT_KEY);
    } catch {}
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={26} color={Colors.light.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Find Restaurants</Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 20 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.label}>Where are you looking?</Text>
        <Text style={styles.helper}>
          Enter a US city (e.g. <Text style={styles.helperBold}>Austin, TX</Text>) or a 5-digit ZIP
          code.
        </Text>

        <View style={[styles.inputWrap, error && styles.inputWrapError]}>
          <Ionicons name="location-outline" size={20} color={Colors.light.textMuted} />
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={(t) => {
              setQuery(t);
              if (error) setError(null);
            }}
            placeholder="City, ST  or  ZIP"
            placeholderTextColor={Colors.light.textMuted}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={onSearch}
            autoFocus
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery("")}>
              <Ionicons name="close-circle" size={18} color={Colors.light.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        {error && (
          <View style={styles.errorRow}>
            <Ionicons name="alert-circle" size={16} color="#D32F2F" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.searchBtn, (loading || !query.trim()) && styles.searchBtnDisabled]}
          onPress={onSearch}
          disabled={loading || !query.trim()}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="search" size={18} color="#fff" />
              <Text style={styles.searchBtnText}>Search</Text>
            </>
          )}
        </TouchableOpacity>

        {recent.length > 0 && (
          <View style={styles.recentSection}>
            <View style={styles.recentHeader}>
              <Text style={styles.recentTitle}>Recent</Text>
              <TouchableOpacity onPress={clearRecent}>
                <Text style={styles.clearText}>Clear</Text>
              </TouchableOpacity>
            </View>
            {recent.map((r) => (
              <TouchableOpacity
                key={r.query}
                style={styles.recentRow}
                onPress={() => goToNearby(r)}
                activeOpacity={0.7}
              >
                <View style={styles.recentIcon}>
                  <Ionicons name="time-outline" size={18} color={Colors.light.textSecondary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.recentLabel}>{r.label}</Text>
                  <Text style={styles.recentSub}>{r.query}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={Colors.light.textMuted} />
              </TouchableOpacity>
            ))}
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
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  backBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  headerTitle: {
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  label: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 6,
  },
  helper: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginBottom: 18,
    lineHeight: 20,
  },
  helperBold: { fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.light.card,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 54,
  },
  inputWrapError: { borderColor: "#D32F2F" },
  input: {
    flex: 1,
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
  },
  errorText: { fontSize: 13, fontFamily: "Inter_500Medium", color: "#D32F2F", flex: 1 },
  searchBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    height: 52,
    marginTop: 18,
  },
  searchBtnDisabled: { opacity: 0.5 },
  searchBtnText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  recentSection: { marginTop: 32 },
  recentHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  recentTitle: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  clearText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.primary,
  },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  recentIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  recentLabel: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
    marginBottom: 2,
  },
  recentSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
});
