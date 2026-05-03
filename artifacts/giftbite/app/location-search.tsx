import React, { useEffect, useRef, useState } from "react";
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
  Alert,
  Linking,
} from "react-native";
import { router, useLocalSearchParams, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import * as Location from "expo-location";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import { LocationPreviewMap } from "@/components/LocationPreviewMap";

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

interface LocationSuggestion {
  label: string;
  query: string;
  lat: number;
  lng: number;
  city?: string;
  state?: string;
  zip?: string;
  kind: "city" | "zip";
}

export default function LocationSearchScreen() {
  const insets = useSafeAreaInsets();
  const { apiGet, setLastLocation } = useApp();
  const params = useLocalSearchParams<{ prefill?: string }>();
  const [query, setQuery] = useState(params.prefill ? String(params.prefill) : "");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<RecentLocation[]>([]);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [previewLoc, setPreviewLoc] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const suggestCacheRef = useRef<Map<string, LocationSuggestion[]>>(new Map());
  const suggestReqIdRef = useRef(0);
  const SUGGEST_CACHE_MAX = 50;

  const cacheSuggestions = (key: string, value: LocationSuggestion[]) => {
    const c = suggestCacheRef.current;
    if (c.has(key)) c.delete(key);
    c.set(key, value);
    if (c.size > SUGGEST_CACHE_MAX) {
      const firstKey = c.keys().next().value;
      if (firstKey !== undefined) c.delete(firstKey);
    }
  };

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

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      suggestReqIdRef.current++;
      setSuggestions([]);
      setSuggestLoading(false);
      setShowSuggestions(false);
      setPreviewLoc(null);
      return;
    }
    const cacheKey = trimmed.toLowerCase();
    const cached = suggestCacheRef.current.get(cacheKey);
    if (cached) {
      suggestReqIdRef.current++;
      setSuggestions(cached);
      setSuggestLoading(false);
      setShowSuggestions(true);
      if (cached.length > 0) {
        setPreviewLoc({ lat: cached[0].lat, lng: cached[0].lng, label: cached[0].label });
      }
      return;
    }
    setShowSuggestions(true);
    const reqId = ++suggestReqIdRef.current;
    setSuggestLoading(true);
    const handle = setTimeout(async () => {
      try {
        const result = await apiGet(`/geocode/suggest?q=${encodeURIComponent(trimmed)}`);
        const list: LocationSuggestion[] = Array.isArray(result?.suggestions)
          ? result.suggestions
          : [];
        cacheSuggestions(cacheKey, list);
        if (reqId !== suggestReqIdRef.current) return;
        setSuggestions(list);
        if (list.length > 0) {
          setPreviewLoc({ lat: list[0].lat, lng: list[0].lng, label: list[0].label });
        }
      } catch {
        if (reqId !== suggestReqIdRef.current) return;
        setSuggestions([]);
      } finally {
        if (reqId === suggestReqIdRef.current) setSuggestLoading(false);
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [query, apiGet]);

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

  const onSelectSuggestion = async (s: LocationSuggestion) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setQuery(s.query);
    setError(null);
    setShowSuggestions(false);
    setPreviewLoc({ lat: s.lat, lng: s.lng, label: s.label });
    suggestReqIdRef.current++;
    setSuggestLoading(false);
    const loc: RecentLocation = {
      query: s.query,
      label: s.label,
      lat: s.lat,
      lng: s.lng,
      city: s.city,
      state: s.state,
      zip: s.zip,
    };
    await persistRecent(loc);
    goToNearby(loc);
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

  const showPermissionDeniedAlert = () => {
    if (Platform.OS === "web") {
      setError(
        "Location permission denied. Enable location access in your browser settings, or enter a city or ZIP below.",
      );
      return;
    }
    Alert.alert(
      "Location permission needed",
      "To find restaurants near you, allow Giftly to access your location in Settings. You can also enter a city or ZIP instead.",
      [
        { text: "Not now", style: "cancel" },
        { text: "Open Settings", onPress: () => Linking.openSettings() },
      ],
    );
  };

  const useCurrentLocation = async () => {
    if (gpsLoading) return;
    setError(null);
    setGpsLoading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      if (Platform.OS === "web") {
        if (!("geolocation" in navigator)) {
          setError("Your browser does not support location. Enter a city or ZIP instead.");
          return;
        }
        const coords = await new Promise<{ latitude: number; longitude: number }>(
          (resolve, reject) => {
            navigator.geolocation.getCurrentPosition(
              (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
              (err) => reject(err),
              { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
            );
          },
        );
        goToNearby({
          query: "",
          label: "Current location",
          lat: coords.latitude,
          lng: coords.longitude,
        });
        return;
      }

      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        showPermissionDeniedAlert();
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      goToNearby({
        query: "",
        label: "Current location",
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      });
    } catch (e: any) {
      if (Platform.OS === "web" && e && typeof e === "object" && "code" in e && e.code === 1) {
        showPermissionDeniedAlert();
      } else {
        setError("Couldn't get your location. Try again or enter a city or ZIP below.");
      }
    } finally {
      setGpsLoading(false);
    }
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

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 12);
  const bottomPad = insets.bottom + (Platform.OS === "web" ? 34 : 24);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topPad }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={26} color={Colors.light.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Find Restaurants</Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 20, paddingBottom: bottomPad + 20 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.label}>Where are you looking?</Text>
        <Text style={styles.helper}>
          Enter a US city (e.g. <Text style={styles.helperBold}>Austin, TX</Text>) or a 5-digit ZIP
          code.
        </Text>

        {previewLoc && (
          <View>
            <LocationPreviewMap lat={previewLoc.lat} lng={previewLoc.lng} label={previewLoc.label} />
            <Text style={styles.previewLabel} numberOfLines={1}>
              <Ionicons name="location" size={12} color={Colors.primary} />  {previewLoc.label}
            </Text>
          </View>
        )}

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

        {showSuggestions && query.trim().length >= 2 && (
          <View style={styles.suggestBox} testID="suggestion-list">
            {suggestLoading && suggestions.length === 0 ? (
              <View style={styles.suggestStatusRow}>
                <ActivityIndicator size="small" color={Colors.light.textMuted} />
                <Text style={styles.suggestStatusText}>Looking up…</Text>
              </View>
            ) : suggestions.length === 0 ? (
              !suggestLoading && (
                <View style={styles.suggestStatusRow}>
                  <Ionicons name="search-outline" size={16} color={Colors.light.textMuted} />
                  <Text style={styles.suggestStatusText}>No matches yet — keep typing</Text>
                </View>
              )
            ) : (
              suggestions.map((s, idx) => (
                <TouchableOpacity
                  key={`${s.kind}-${s.label}-${idx}`}
                  style={[
                    styles.suggestRow,
                    idx === suggestions.length - 1 && styles.suggestRowLast,
                  ]}
                  onPress={() => onSelectSuggestion(s)}
                  activeOpacity={0.6}
                  testID={`suggestion-${idx}`}
                >
                  <Ionicons
                    name={s.kind === "zip" ? "mail-outline" : "location-outline"}
                    size={18}
                    color={Colors.light.textSecondary}
                  />
                  <Text style={styles.suggestText} numberOfLines={1}>
                    {s.label}
                  </Text>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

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
          testID="search-btn"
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

        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>or</Text>
          <View style={styles.dividerLine} />
        </View>

        <TouchableOpacity
          style={[styles.gpsBtn, gpsLoading && styles.gpsBtnDisabled]}
          onPress={useCurrentLocation}
          disabled={gpsLoading}
          activeOpacity={0.85}
          testID="use-current-location-btn"
        >
          {gpsLoading ? (
            <ActivityIndicator color={Colors.primary} />
          ) : (
            <>
              <Ionicons name="navigate" size={18} color={Colors.primary} />
              <Text style={styles.gpsBtnText}>Use current location</Text>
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
  previewLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
    marginTop: -8,
    marginBottom: 14,
    textAlign: "center",
  },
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
  suggestBox: {
    marginTop: 10,
    backgroundColor: Colors.light.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: 12,
    overflow: "hidden",
  },
  suggestRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  suggestRowLast: { borderBottomWidth: 0 },
  suggestText: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  suggestStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  suggestStatusText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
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
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 18,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: Colors.light.border },
  dividerText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  gpsBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary + "15",
    borderRadius: 14,
    height: 52,
    marginTop: 14,
    borderWidth: 1.5,
    borderColor: Colors.primary + "40",
  },
  gpsBtnDisabled: { opacity: 0.6 },
  gpsBtnText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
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
