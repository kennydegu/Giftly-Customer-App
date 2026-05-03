import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  SectionList,
  ActivityIndicator,
  Platform,
  Linking,
  AppState,
  AppStateStatus,
  Image,
  Animated,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Contacts from "expo-contacts";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";

const API_BASE = process.env.EXPO_PUBLIC_DOMAIN
  ? `https://${process.env.EXPO_PUBLIC_DOMAIN}/api`
  : "/api";

interface ContactResult {
  id: string;
  name: string;
  phone: string;
  initials: string;
  photoUri?: string;
  giftlyUserId?: string;
  giftlyPhoto?: string | null;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  onSelect: (name: string, phone: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(" ");
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

const AVATAR_PALETTE = [
  "#E8442A",
  "#F5A623",
  "#D4506E",
  "#C4321A",
  "#E07B3A",
  "#B5507A",
  "#C97B3E",
  "#8C3D5F",
];

function getAvatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits[0] === "1") return digits.slice(1);
  return digits;
}

function toE164(digits: string): string {
  return `+1${digits}`;
}

function formatDisplay(digits: string): string {
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
}

// Session-level cache: keyed by sorted comma-joined E.164 list. Reopening
// the sheet within the same app session reuses the previous Giftly lookup.
type GiftlyMatch = { id: string; phone: string; name: string; profilePhoto: string | null };
const sessionGiftlyCache = new Map<string, Map<string, GiftlyMatch>>();

interface RecentRecipient {
  phone: string;
  name: string;
  giftlyUserId: string | null;
  giftlyPhoto: string | null;
  lastGiftedAt: string;
}

export function ContactsPicker({ visible, onClose, onSelect }: Props) {
  const { apiPost, apiGet, token } = useApp();

  // Build a fetchable URL for another user's profile photo. The /users/:id/photo
  // endpoint requires auth, and React Native's <Image> can't reliably attach
  // an Authorization header — so we pass the token as a query param the same
  // way the profile screen does for its own photo.
  const buildGiftlyPhotoUrl = useCallback(
    (userId: string, objectPath: string) => {
      if (!token) return undefined;
      return `${API_BASE}/users/${encodeURIComponent(userId)}/photo?token=${encodeURIComponent(
        token,
      )}&v=${encodeURIComponent(objectPath)}`;
    },
    [token],
  );
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "denied">("idle");
  const [contacts, setContacts] = useState<ContactResult[]>([]);
  const [recents, setRecents] = useState<ContactResult[]>([]);
  const [query, setQuery] = useState("");
  const appState = useRef(AppState.currentState);
  // Track per-contact invite state so the row can show "Sending…" / "Invited"
  // without blocking the rest of the picker. Keyed by 10-digit phone.
  const [inviteState, setInviteState] = useState<Record<string, "sending" | "sent" | "error">>({});
  // Track avatar URLs that failed to load (e.g. 404 because the recipient
  // hid their profile after we cached the photo path) so we can fall back
  // to initials instead of rendering a blank box.
  const [failedPhotos, setFailedPhotos] = useState<Record<string, true>>({});
  const [toast, setToast] = useState<{ msg: string; kind: "success" | "error" } | null>(null);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (msg: string, kind: "success" | "error" = "success") => {
      setToast({ msg, kind });
      Animated.timing(toastOpacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }).start();
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => {
        Animated.timing(toastOpacity, {
          toValue: 0,
          duration: 240,
          useNativeDriver: true,
        }).start(() => setToast(null));
      }, 2200);
    },
    [toastOpacity]
  );

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const handleInvite = useCallback(
    async (contact: ContactResult) => {
      if (inviteState[contact.phone] === "sending" || inviteState[contact.phone] === "sent") return;
      setInviteState((s) => ({ ...s, [contact.phone]: "sending" }));
      try {
        await apiPost("/users/invite", {
          phone: toE164(contact.phone),
          name: contact.name,
        });
        setInviteState((s) => ({ ...s, [contact.phone]: "sent" }));
        const first = contact.name.trim().split(" ")[0] || "your contact";
        showToast(`Invite sent to ${first}`);
      } catch {
        setInviteState((s) => ({ ...s, [contact.phone]: "error" }));
        showToast("Couldn't send invite. Try again.", "error");
      }
    },
    [apiPost, inviteState, showToast]
  );

  const loadRecents = useCallback(async () => {
    try {
      const resp = await apiGet("/users/me/recent-recipients");
      const list: RecentRecipient[] = Array.isArray(resp?.recipients) ? resp.recipients : [];
      const mapped: ContactResult[] = list
        .map((r) => {
          const digits = normalizePhone(r.phone);
          if (digits.length !== 10) return null;
          const displayName = r.name?.trim() || formatDisplay(digits);
          return {
            id: `recent-${digits}`,
            name: displayName,
            phone: digits,
            initials: getInitials(displayName),
            giftlyUserId: r.giftlyUserId || undefined,
            giftlyPhoto: r.giftlyPhoto || undefined,
          } as ContactResult;
        })
        .filter((v): v is ContactResult => v !== null);
      setRecents(mapped);
    } catch {
      // Silently degrade — recents are an enhancement, not required.
    }
  }, [apiGet]);

  const loadContacts = useCallback(async () => {
    // Web has no native address book — skip the expo-contacts path entirely
    // and let the picker render with just recents + the optional browser
    // Contact Picker API row.
    if (Platform.OS === "web") {
      setStatus("ready");
      return;
    }
    setStatus("loading");
    const { status: perm } = await Contacts.requestPermissionsAsync();
    if (perm !== "granted") {
      setStatus("denied");
      return;
    }
    const { data } = await Contacts.getContactsAsync({
      fields: [
        Contacts.Fields.Name,
        Contacts.Fields.PhoneNumbers,
        Contacts.Fields.Image,
        Contacts.Fields.ImageAvailable,
      ],
      sort: Contacts.SortTypes.FirstName,
    });

    const results: ContactResult[] = [];
    const seenPhones = new Set<string>();
    for (const c of data) {
      if (!c.name || !c.phoneNumbers?.length) continue;
      for (const pn of c.phoneNumbers) {
        if (!pn.number) continue;
        const digits = normalizePhone(pn.number);
        if (digits.length !== 10) continue;
        if (seenPhones.has(digits)) continue;
        seenPhones.add(digits);
        const photoUri = c.imageAvailable && c.image?.uri ? c.image.uri : undefined;
        results.push({
          id: `${c.id}-${digits}`,
          name: c.name,
          phone: digits,
          initials: getInitials(c.name),
          photoUri,
        });
        break;
      }
    }

    setContacts(results);
    setStatus("ready");

    // Batch-lookup which contacts are already on Giftly. Cache per-session.
    if (results.length > 0) {
      const e164List = results.map((r) => toE164(r.phone));
      const cacheKey = [...e164List].sort().join(",");
      const cached = sessionGiftlyCache.get(cacheKey);
      if (cached) {
        applyGiftlyMatches(results, cached);
        return;
      }
      try {
        const resp = await apiPost("/users/by-phones/lookup", { phones: e164List });
        const matches: GiftlyMatch[] = Array.isArray(resp?.matches) ? resp.matches : [];
        const matchMap = new Map<string, GiftlyMatch>();
        for (const m of matches) matchMap.set(m.phone, m);
        sessionGiftlyCache.set(cacheKey, matchMap);
        applyGiftlyMatches(results, matchMap);
      } catch {
        // Silently degrade — still show contacts without "On Giftly" section
      }
    }
  }, [apiPost]);

  // Apply Giftly matches by mutating-then-setting state to the same array shape.
  function applyGiftlyMatches(base: ContactResult[], matchMap: Map<string, GiftlyMatch>) {
    const enriched = base.map((c) => {
      const m = matchMap.get(toE164(c.phone));
      if (!m) return c;
      return {
        ...c,
        giftlyUserId: m.id,
        giftlyPhoto: m.profilePhoto,
        // Keep the user's local address-book name — it's what they recognize.
        // Fall back to the Giftly account name only if the local name is empty.
        name: c.name || m.name,
      };
    });
    setContacts(enriched);
  }

  useEffect(() => {
    if (visible) {
      // Recents are independent of contacts permission — fetch every open so
      // the section reflects the latest gifts the user just sent.
      loadRecents();
      if (status === "idle" || status === "denied") {
        loadContacts();
      }
    }
    if (!visible) {
      setQuery("");
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return;

    const subscription = AppState.addEventListener(
      "change",
      async (nextState: AppStateStatus) => {
        if (
          appState.current.match(/inactive|background/) &&
          nextState === "active" &&
          status === "denied"
        ) {
          setStatus("idle");
          await loadContacts();
        }
        appState.current = nextState;
      }
    );

    return () => subscription.remove();
  }, [visible, status, loadContacts]);

  // Merge Giftly enrichment from contacts into recents (so a recent recipient
  // who is also in the address book gets the local photo and a fresh name).
  const enrichedRecents = useMemo(() => {
    if (recents.length === 0) return recents;
    const byPhone = new Map(contacts.map((c) => [c.phone, c]));
    return recents.map((r) => {
      const c = byPhone.get(r.phone);
      if (!c) return r;
      return {
        ...r,
        name: c.name || r.name,
        initials: getInitials(c.name || r.name),
        photoUri: c.photoUri,
        giftlyUserId: r.giftlyUserId || c.giftlyUserId,
        giftlyPhoto: r.giftlyPhoto || c.giftlyPhoto,
      };
    });
  }, [recents, contacts]);

  const filterRows = useCallback(
    (rows: ContactResult[]) => {
      const q = query.trim().toLowerCase();
      const qDigits = query.replace(/\D/g, "");
      if (!q) return rows;
      return rows.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (qDigits && c.phone.includes(qDigits))
      );
    },
    [query]
  );

  const sections = useMemo(() => {
    const filteredContacts = filterRows(contacts);
    const filteredRecents = filterRows(enrichedRecents);
    // Hide recents from the contacts list to avoid duplication.
    const recentPhones = new Set(filteredRecents.map((r) => r.phone));
    const remaining = filteredContacts.filter((c) => !recentPhones.has(c.phone));
    const onGiftly = remaining.filter((c) => !!c.giftlyUserId);
    const others = remaining.filter((c) => !c.giftlyUserId);
    const out: { title: string; data: ContactResult[] }[] = [];
    if (filteredRecents.length > 0) out.push({ title: "Recent", data: filteredRecents });
    if (onGiftly.length > 0) out.push({ title: "On Giftly", data: onGiftly });
    if (others.length > 0) out.push({ title: "From your contacts", data: others });
    return out;
  }, [contacts, enrichedRecents, filterRows]);

  // Browser Contact Picker API (Chrome on Android, some Edge builds). When
  // present we surface a tappable row that opens the native browser picker
  // and pipes the result back through onSelect just like the expo-contacts
  // flow. Detected once per render — feature-detection is cheap.
  const browserContactPicker = useMemo(() => {
    if (Platform.OS !== "web") return null;
    if (typeof navigator === "undefined") return null;
    const nav = navigator as unknown as {
      contacts?: { select?: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ name?: string[]; tel?: string[] }>> };
    };
    return nav.contacts?.select ? nav.contacts : null;
  }, []);

  const handleBrowserPick = useCallback(async () => {
    if (!browserContactPicker?.select) return;
    try {
      const picked = await browserContactPicker.select(["name", "tel"], { multiple: false });
      const first = picked?.[0];
      const tel = first?.tel?.[0];
      if (!tel) return;
      const digits = normalizePhone(tel);
      if (digits.length !== 10) {
        showToast("That contact doesn't have a US phone number.", "error");
        return;
      }
      const name = first?.name?.[0]?.trim() || formatDisplay(digits);
      onSelect(name, formatDisplay(digits));
      onClose();
    } catch {
      // User cancelled or denied — no-op.
    }
  }, [browserContactPicker, onClose, onSelect, showToast]);

  const renderItem = ({ item, section }: { item: ContactResult; section: { title: string } }) => {
    const avatarColor = getAvatarColor(item.name);
    const isGiftly = !!item.giftlyUserId;
    // Prefer the friend's Giftly profile photo (served via authed endpoint)
    // over the local address-book photo so senders see the same avatar the
    // recipient picked. Fall back to the device contact photo, then initials.
    const giftlyPhotoUrl =
      item.giftlyUserId && item.giftlyPhoto
        ? buildGiftlyPhotoUrl(item.giftlyUserId, item.giftlyPhoto)
        : undefined;
    // If the Giftly photo fetch previously failed (e.g. recipient hid their
    // profile or the cached object path is stale), fall back to the local
    // address-book photo or initials instead of leaving a blank avatar.
    const giftlyPhotoUsable = giftlyPhotoUrl && !failedPhotos[giftlyPhotoUrl];
    const photo = giftlyPhotoUsable ? giftlyPhotoUrl : item.photoUri;
    // Invite affordance only for non-Giftly contacts in the "From your contacts"
    // section. Recents and on-Giftly users don't need it.
    const showInvite = !isGiftly && section.title === "From your contacts";
    const inv = inviteState[item.phone];
    return (
      <TouchableOpacity
        style={styles.row}
        onPress={() => {
          onSelect(item.name, formatDisplay(item.phone));
          onClose();
        }}
        activeOpacity={0.75}
      >
        {photo ? (
          <Image
            source={{ uri: photo }}
            style={styles.avatar}
            onError={() => {
              if (giftlyPhotoUrl && photo === giftlyPhotoUrl) {
                setFailedPhotos((s) =>
                  s[giftlyPhotoUrl] ? s : { ...s, [giftlyPhotoUrl]: true },
                );
              }
            }}
          />
        ) : (
          <View style={[styles.avatar, styles.avatarPlaceholder, { backgroundColor: avatarColor + "22" }]}>
            <Text style={[styles.avatarText, { color: avatarColor }]}>{item.initials}</Text>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <View style={styles.nameRow}>
            <Text style={styles.contactName} numberOfLines={1}>{item.name}</Text>
            {isGiftly && (
              <View style={styles.giftlyBadge}>
                <Ionicons name="gift" size={10} color={Colors.primary} />
                <Text style={styles.giftlyBadgeText}>Giftly</Text>
              </View>
            )}
          </View>
          <Text style={styles.contactPhone}>{formatDisplay(item.phone)}</Text>
        </View>
        {showInvite ? (
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation?.();
              handleInvite(item);
            }}
            disabled={inv === "sending" || inv === "sent"}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={[
              styles.inviteBtn,
              inv === "sent" && styles.inviteBtnSent,
              inv === "sending" && styles.inviteBtnSending,
            ]}
            activeOpacity={0.7}
          >
            {inv === "sending" ? (
              <ActivityIndicator size="small" color={Colors.primary} />
            ) : (
              <>
                <Ionicons
                  name={inv === "sent" ? "checkmark" : "paper-plane-outline"}
                  size={12}
                  color={inv === "sent" ? Colors.light.textSecondary : Colors.primary}
                />
                <Text
                  style={[
                    styles.inviteBtnText,
                    inv === "sent" && styles.inviteBtnTextSent,
                  ]}
                >
                  {inv === "sent" ? "Invited" : "Invite"}
                </Text>
              </>
            )}
          </TouchableOpacity>
        ) : (
          <Ionicons name="chevron-forward" size={18} color={Colors.light.border} />
        )}
      </TouchableOpacity>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.sheet}>
        <View style={styles.handle} />

        <View style={styles.header}>
          <Text style={styles.title}>Choose a Contact</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={22} color={Colors.light.text} />
          </TouchableOpacity>
        </View>

        {status === "ready" && (sections.length > 0 || Platform.OS !== "web") && (
          <View style={styles.searchBar}>
            <Ionicons name="search" size={17} color={Colors.light.textMuted} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search name or number..."
              placeholderTextColor={Colors.light.textMuted}
              autoCorrect={false}
              clearButtonMode="while-editing"
            />
          </View>
        )}

        {status === "ready" && browserContactPicker && (
          <TouchableOpacity
            style={styles.browserPickRow}
            onPress={handleBrowserPick}
            activeOpacity={0.85}
          >
            <View style={styles.browserPickIcon}>
              <Ionicons name="people" size={18} color={Colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.browserPickTitle}>Pick from device contacts</Text>
              <Text style={styles.browserPickSub}>Opens your browser's contact picker</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.light.textMuted} />
          </TouchableOpacity>
        )}

        {status === "loading" && (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={Colors.primary} />
            <Text style={styles.hint}>Loading contacts...</Text>
          </View>
        )}

        {status === "denied" && (
          <View style={styles.center}>
            <View style={styles.deniedIcon}>
              <Ionicons name="people-outline" size={40} color={Colors.light.textMuted} />
            </View>
            <Text style={styles.deniedTitle}>Contacts Access Needed</Text>
            <Text style={styles.deniedText}>
              Allow Giftly to access your contacts so you can pick a recipient without typing.
            </Text>
            <TouchableOpacity style={styles.settingsBtn} onPress={() => Linking.openSettings()}>
              <Text style={styles.settingsBtnText}>Open Settings</Text>
            </TouchableOpacity>
          </View>
        )}

        {status === "ready" && sections.length === 0 && (
          <View style={styles.center}>
            {Platform.OS === "web" ? (
              <>
                <View style={styles.deniedIcon}>
                  <Ionicons name="people-outline" size={40} color={Colors.light.textMuted} />
                </View>
                <Text style={styles.deniedTitle}>No recent recipients yet</Text>
                <Text style={styles.deniedText}>
                  {browserContactPicker
                    ? "Tap \"Pick from device contacts\" above, or close this and enter a number manually."
                    : "Your browser can't read your address book. Close this and enter a phone number manually — once you send a gift, recents will show up here."}
                </Text>
              </>
            ) : (
              <Text style={styles.hint}>
                {query ? "No contacts match your search." : "No contacts with phone numbers found."}
              </Text>
            )}
          </View>
        )}

        {status === "ready" && sections.length > 0 && (
          <SectionList
            sections={sections}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 40 }}
            stickySectionHeadersEnabled={false}
            renderSectionHeader={({ section: { title } }) => (
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionHeaderText}>{title}</Text>
              </View>
            )}
            renderItem={renderItem}
          />
        )}

        {toast && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.toast,
              toast.kind === "error" && styles.toastError,
              { opacity: toastOpacity },
            ]}
          >
            <Ionicons
              name={toast.kind === "error" ? "alert-circle" : "checkmark-circle"}
              size={16}
              color="#fff"
            />
            <Text style={styles.toastText}>{toast.msg}</Text>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    backgroundColor: Colors.light.background,
    paddingTop: 8,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.border,
    alignSelf: "center",
    marginBottom: 8,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  title: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.light.card,
    margin: 16,
    borderRadius: 13,
    paddingHorizontal: 14,
    paddingVertical: 11,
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
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 12,
  },
  hint: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    textAlign: "center",
    marginTop: 8,
  },
  deniedIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  deniedTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    textAlign: "center",
  },
  deniedText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    textAlign: "center",
    lineHeight: 21,
  },
  settingsBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 32,
    marginTop: 8,
  },
  settingsBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  sectionHeader: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 8,
    backgroundColor: Colors.light.background,
  },
  sectionHeaderText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    color: Colors.light.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  avatarPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 2,
  },
  contactName: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  giftlyBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: Colors.primary + "14",
    borderWidth: 1,
    borderColor: Colors.primary + "33",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 9,
  },
  giftlyBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
    letterSpacing: 0.3,
  },
  contactPhone: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
  },
  inviteBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: Colors.primary + "14",
    borderWidth: 1,
    borderColor: Colors.primary + "33",
    minWidth: 64,
    justifyContent: "center",
  },
  inviteBtnSending: {
    backgroundColor: Colors.primary + "0A",
  },
  inviteBtnSent: {
    backgroundColor: Colors.light.surface,
    borderColor: Colors.light.border,
  },
  inviteBtnText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
    letterSpacing: 0.2,
  },
  inviteBtnTextSent: {
    color: Colors.light.textSecondary,
  },
  toast: {
    position: "absolute",
    bottom: 28,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(20,20,20,0.92)",
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 22,
    maxWidth: "86%",
  },
  toastError: {
    backgroundColor: "rgba(176,42,42,0.95)",
  },
  toastText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  browserPickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 13,
    backgroundColor: Colors.primary + "10",
    borderWidth: 1,
    borderColor: Colors.primary + "33",
  },
  browserPickIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.primary + "1A",
    alignItems: "center",
    justifyContent: "center",
  },
  browserPickTitle: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  browserPickSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
});
