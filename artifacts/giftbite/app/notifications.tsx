import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Platform,
  ActivityIndicator,
} from "react-native";
import { router, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";

type ApiPatchFn = (path: string, body: unknown) => Promise<unknown>;

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

type PrefKey =
  | "push_giftReceived"
  | "push_orderStatus"
  | "push_occasions"
  | "push_recommendations"
  | "push_announcements"
  | "sms_orderConfirmations"
  | "sms_deliveryUpdates"
  | "email_receipts"
  | "email_weeklyDigest"
  | "email_promotions";

type Prefs = Record<PrefKey, boolean>;

const DEFAULT_PREFS: Prefs = {
  push_giftReceived: true,
  push_orderStatus: true,
  push_occasions: true,
  push_recommendations: false,
  push_announcements: false,
  sms_orderConfirmations: true,
  sms_deliveryUpdates: true,
  email_receipts: true,
  email_weeklyDigest: false,
  email_promotions: false,
};

// Legacy device-only cache. Reads are migrated up to the server on first load
// after upgrade, after which the local copy is removed. Writes no longer go
// here — preferences live on the server so they sync across devices.
const STORAGE_KEY_PREFIX = "giftly_notification_prefs_";
const MIGRATED_KEY_PREFIX = "giftly_notification_prefs_migrated_";
const storageKeyForUser = (userId: string) => `${STORAGE_KEY_PREFIX}${userId}`;
const migratedKeyForUser = (userId: string) => `${MIGRATED_KEY_PREFIX}${userId}`;

function isPrefs(v: unknown): v is Partial<Prefs> {
  return !!v && typeof v === "object";
}

async function migrateLocalPrefs(
  userId: string,
  apiPatch: ApiPatchFn,
): Promise<Partial<Prefs> | null> {
  try {
    const alreadyMigrated = await AsyncStorage.getItem(migratedKeyForUser(userId));
    if (alreadyMigrated === "1") return null;
    const raw = await AsyncStorage.getItem(storageKeyForUser(userId));
    if (!raw) {
      // Nothing to migrate; mark done so we don't keep checking.
      await AsyncStorage.setItem(migratedKeyForUser(userId), "1").catch(() => {});
      return null;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    if (!isPrefs(parsed)) {
      await AsyncStorage.setItem(migratedKeyForUser(userId), "1").catch(() => {});
      return null;
    }
    // Only forward known boolean keys.
    const cleaned: Partial<Prefs> = {};
    for (const k of Object.keys(DEFAULT_PREFS) as PrefKey[]) {
      const val = (parsed as Partial<Prefs>)[k];
      if (typeof val === "boolean") cleaned[k] = val;
    }
    if (Object.keys(cleaned).length === 0) {
      await AsyncStorage.setItem(migratedKeyForUser(userId), "1").catch(() => {});
      return null;
    }
    await apiPatch("/users/me/notification-preferences", cleaned);
    await AsyncStorage.setItem(migratedKeyForUser(userId), "1").catch(() => {});
    await AsyncStorage.removeItem(storageKeyForUser(userId)).catch(() => {});
    return cleaned;
  } catch {
    // Migration is best-effort; never throw.
    return null;
  }
}

type RowDef = {
  key: PrefKey;
  icon: IoniconName;
  label: string;
  subtitle?: string;
};

type SectionDef = {
  title: string;
  description: string;
  rows: RowDef[];
};

const SECTIONS: SectionDef[] = [
  {
    title: "Push Notifications",
    description: "Alerts sent directly to your phone.",
    rows: [
      {
        key: "push_giftReceived",
        icon: "gift-outline",
        label: "Gift received",
        subtitle: "Someone sent you a Giftly gift",
      },
      {
        key: "push_orderStatus",
        icon: "bag-check-outline",
        label: "Order status updates",
        subtitle: "When your gift order is being prepared or delivered",
      },
      {
        key: "push_occasions",
        icon: "calendar-outline",
        label: "Occasions & birthday reminders",
        subtitle: "Upcoming birthdays and special dates",
      },
      {
        key: "push_recommendations",
        icon: "sparkles-outline",
        label: "New gift recommendations",
        subtitle: "Personalized ideas you might love",
      },
      {
        key: "push_announcements",
        icon: "megaphone-outline",
        label: "App announcements",
        subtitle: "New features and important updates",
      },
    ],
  },
  {
    title: "SMS Notifications",
    description: "Text messages to your phone number.",
    rows: [
      {
        key: "sms_orderConfirmations",
        icon: "receipt-outline",
        label: "Order confirmations",
        subtitle: "Texted when an order is placed",
      },
      {
        key: "sms_deliveryUpdates",
        icon: "bicycle-outline",
        label: "Delivery updates",
        subtitle: "Live updates as your gift is on the way",
      },
    ],
  },
  {
    title: "Email Notifications",
    description: "Sent to your saved email address.",
    rows: [
      {
        key: "email_receipts",
        icon: "document-text-outline",
        label: "Order receipts",
        subtitle: "Itemized receipts for each gift sent",
      },
      {
        key: "email_weeklyDigest",
        icon: "newspaper-outline",
        label: "Weekly gift ideas digest",
        subtitle: "A roundup of trending gifts every week",
      },
      {
        key: "email_promotions",
        icon: "pricetag-outline",
        label: "Promotions & offers",
        subtitle: "Discounts and limited-time deals",
      },
    ],
  },
];

function ToggleRow({
  icon,
  label,
  subtitle,
  value,
  onValueChange,
  isLast,
}: {
  icon: IoniconName;
  label: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  isLast: boolean;
}) {
  return (
    <View>
      <View style={styles.row}>
        <View style={styles.rowIconBg}>
          <Ionicons name={icon} size={20} color={Colors.light.textSecondary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.rowLabel}>{label}</Text>
          {subtitle && <Text style={styles.rowSubtitle}>{subtitle}</Text>}
        </View>
        <Switch
          value={value}
          onValueChange={onValueChange}
          trackColor={{ false: Colors.light.border, true: Colors.primary }}
          thumbColor={Platform.OS === "android" ? "#fff" : undefined}
          ios_backgroundColor={Colors.light.border}
        />
      </View>
      {!isLast && <View style={styles.divider} />}
    </View>
  );
}

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const { user, apiGet, apiPatch } = useApp();
  const topPad = insets.top + (Platform.OS === "web" ? 67 : 12);

  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setHydrated(false);
    setPrefs(DEFAULT_PREFS);
    if (!user?.id) {
      setHydrated(true);
      return;
    }
    (async () => {
      try {
        // Migrate any legacy device-only prefs up to the server first so the
        // server is the source of truth for the GET that follows.
        await migrateLocalPrefs(user.id, apiPatch);
        const remote = (await apiGet("/users/me/notification-preferences")) as
          | Partial<Prefs>
          | null;
        if (cancelled) return;
        if (remote && typeof remote === "object") {
          setPrefs({ ...DEFAULT_PREFS, ...remote });
        }
      } catch {
        // Network failure: keep defaults so the screen still renders. Toggles
        // will retry on the next change.
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, apiGet, apiPatch]);

  const handleToggle = (key: PrefKey) => (next: boolean) => {
    Haptics.selectionAsync();
    // Optimistic update — revert if the server rejects the change.
    let previous: boolean | undefined;
    setPrefs((prev) => {
      previous = prev[key];
      return { ...prev, [key]: next };
    });
    if (!user?.id) return;
    apiPatch("/users/me/notification-preferences", { [key]: next }).catch(() => {
      setPrefs((prev) => ({ ...prev, [key]: previous ?? prev[key] }));
    });
  };

  if (!user) {
    return (
      <View style={styles.container}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={[styles.header, { paddingTop: topPad }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
            <Ionicons name="chevron-back" size={26} color={Colors.light.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Notifications</Text>
          <View style={styles.backBtn} />
        </View>
        <Text style={styles.empty}>Please sign in to manage your notifications.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topPad }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <Ionicons name="chevron-back" size={26} color={Colors.light.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Notifications</Text>
        <View style={styles.backBtn} />
      </View>

      {!hydrated ? (
        <View style={styles.loading}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingBottom: insets.bottom + (Platform.OS === "web" ? 40 : 24),
          }}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.intro}>
            Choose which alerts you want to receive. You can change these any time.
          </Text>

          {SECTIONS.map((section) => (
            <View key={section.title} style={{ marginTop: 22 }}>
              <Text style={styles.sectionLabel}>{section.title}</Text>
              <Text style={styles.sectionDescription}>{section.description}</Text>
              <View style={styles.card}>
                {section.rows.map((row, idx) => (
                  <ToggleRow
                    key={row.key}
                    icon={row.icon}
                    label={row.label}
                    subtitle={row.subtitle}
                    value={prefs[row.key]}
                    onValueChange={handleToggle(row.key)}
                    isLast={idx === section.rows.length - 1}
                  />
                ))}
              </View>
            </View>
          ))}

          <Text style={styles.footer}>
            Transactional messages required to complete a gift (like delivery confirmations
            for in-progress orders) may still be sent.
          </Text>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  backBtn: { padding: 4, width: 34 },
  headerTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty: {
    textAlign: "center",
    color: Colors.light.textMuted,
    fontFamily: "Inter_400Regular",
    marginTop: 60,
    paddingHorizontal: 32,
  },
  intro: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginTop: 18,
    lineHeight: 20,
  },
  sectionLabel: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginLeft: 4,
  },
  sectionDescription: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 4,
    marginBottom: 10,
    marginLeft: 4,
  },
  card: {
    backgroundColor: Colors.light.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  rowIconBg: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
    marginBottom: 2,
  },
  rowSubtitle: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    lineHeight: 16,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.light.border,
    marginLeft: 66,
  },
  footer: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 24,
    lineHeight: 17,
    paddingHorizontal: 4,
  },
});
