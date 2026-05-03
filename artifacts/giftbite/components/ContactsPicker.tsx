import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  FlatList,
  ActivityIndicator,
  Platform,
  Linking,
  AppState,
  AppStateStatus,
  Image,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Contacts from "expo-contacts";
import { Colors } from "@/constants/colors";

interface ContactResult {
  id: string;
  name: string;
  phone: string;
  initials: string;
  photoUri?: string;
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
  "#E8442A", // coral red (primary)
  "#F5A623", // golden amber
  "#D4506E", // rose
  "#C4321A", // deep coral
  "#E07B3A", // burnt orange
  "#B5507A", // berry
  "#C97B3E", // warm caramel
  "#8C3D5F", // plum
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

function formatDisplay(digits: string): string {
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
}

export function ContactsPicker({ visible, onClose, onSelect }: Props) {
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "denied">("idle");
  const [contacts, setContacts] = useState<ContactResult[]>([]);
  const [query, setQuery] = useState("");
  const appState = useRef(AppState.currentState);

  const loadContacts = useCallback(async () => {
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
    for (const c of data) {
      if (!c.name || !c.phoneNumbers?.length) continue;
      for (const pn of c.phoneNumbers) {
        if (!pn.number) continue;
        const digits = normalizePhone(pn.number);
        if (digits.length !== 10) continue;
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
  }, []);

  // Load contacts when the sheet opens; re-attempt if previously denied so
  // that re-opening the picker (e.g. after granting in Settings without an
  // app-foreground event) automatically retries the permission request.
  useEffect(() => {
    if (visible) {
      if (status === "idle" || status === "denied") {
        loadContacts();
      }
    }
    if (!visible) {
      setQuery("");
    }
  }, [visible]);

  // Re-check permission when user returns from Settings (AppState foreground transition)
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
          // User may have granted permission in Settings — re-attempt
          setStatus("idle");
          await loadContacts();
        }
        appState.current = nextState;
      }
    );

    return () => subscription.remove();
  }, [visible, status, loadContacts]);

  const filtered = query.trim()
    ? contacts.filter(
        (c) =>
          c.name.toLowerCase().includes(query.toLowerCase()) ||
          c.phone.includes(query.replace(/\D/g, ""))
      )
    : contacts;

  if (Platform.OS === "web") return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.sheet}>
        {/* Handle */}
        <View style={styles.handle} />

        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Choose a Contact</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={22} color={Colors.light.text} />
          </TouchableOpacity>
        </View>

        {/* Search */}
        {status === "ready" && (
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

        {/* States */}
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

        {status === "ready" && filtered.length === 0 && (
          <View style={styles.center}>
            <Text style={styles.hint}>
              {query ? "No contacts match your search." : "No contacts with phone numbers found."}
            </Text>
          </View>
        )}

        {status === "ready" && filtered.length > 0 && (
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 40 }}
            renderItem={({ item }) => {
              const avatarColor = getAvatarColor(item.name);
              return (
              <TouchableOpacity
                style={styles.row}
                onPress={() => {
                  onSelect(item.name, formatDisplay(item.phone));
                  onClose();
                }}
                activeOpacity={0.75}
              >
                {item.photoUri ? (
                  <Image source={{ uri: item.photoUri }} style={styles.avatar} />
                ) : (
                  <View style={[styles.avatar, { backgroundColor: avatarColor + "22" }]}>
                    <Text style={[styles.avatarText, { color: avatarColor }]}>{item.initials}</Text>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.contactName}>{item.name}</Text>
                  <Text style={styles.contactPhone}>{formatDisplay(item.phone)}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={Colors.light.border} />
              </TouchableOpacity>
              );
            }}
          />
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
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  contactName: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
    marginBottom: 2,
  },
  contactPhone: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
  },
});
