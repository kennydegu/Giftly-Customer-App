import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Platform,
  ActivityIndicator as Spinner,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import QRCode from "react-native-qrcode-svg";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

interface GiftItem {
  menuItemId?: string;
  name: string;
  price?: number;
  quantity: number;
  photo?: string;
}

interface Gift {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantAddress?: string;
  occasion?: string;
  items: GiftItem[];
  subtotal: number;
  totalAmount: number;
  status: string;
  qrCode?: string;
  redemptionCode?: string;
  expirationDate?: string;
  createdAt: string;
  senderName?: string;
  senderPhone?: string;
  message?: string;
}

function formatItems(items: GiftItem[] | undefined): string {
  if (!Array.isArray(items) || items.length === 0) return "Gift card";
  return items
    .map((i) => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`)
    .join(", ");
}

function formatDate(d: string): string {
  try {
    return new Date(d).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return d;
  }
}

function WalletCard({ gift, onShowQr }: { gift: Gift; onShowQr: (g: Gift) => void }) {
  return (
    <View style={styles.card}>
      {/* Top accent bar */}
      <View style={styles.accentBar} />

      <View style={styles.cardBody}>
        {/* Header row */}
        <View style={styles.cardHeader}>
          <View style={[styles.iconBg, { backgroundColor: Colors.primary + "15" }]}>
            <Ionicons name="gift" size={22} color={Colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.restaurantName} numberOfLines={1}>
              {gift.restaurantName}
            </Text>
            {gift.occasion && (
              <Text style={styles.occasion} numberOfLines={1}>{gift.occasion}</Text>
            )}
          </View>
          <View style={styles.amountWrap}>
            <Text style={styles.amountLabel}>Balance</Text>
            <Text style={styles.amount}>${Number(gift.totalAmount).toFixed(2)}</Text>
          </View>
        </View>

        {/* Items */}
        <View style={styles.divider} />
        <View style={styles.row}>
          <Ionicons name="restaurant-outline" size={14} color={Colors.light.textMuted} />
          <Text style={styles.itemsText} numberOfLines={2}>{formatItems(gift.items)}</Text>
        </View>

        {/* Sender + date */}
        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Ionicons name="person-outline" size={13} color={Colors.light.textMuted} />
            <Text style={styles.metaText} numberOfLines={1}>
              From {gift.senderName || "a friend"}
            </Text>
          </View>
          <View style={styles.metaItem}>
            <Ionicons name="calendar-outline" size={13} color={Colors.light.textMuted} />
            <Text style={styles.metaText}>{formatDate(gift.createdAt)}</Text>
          </View>
        </View>

        {/* Reveal CTA */}
        <TouchableOpacity
          style={styles.revealCTA}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            onShowQr(gift);
          }}
          activeOpacity={0.85}
        >
          <Ionicons name="qr-code" size={18} color={Colors.primary} />
          <Text style={styles.revealCTAText}>Tap to show QR code</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function QrModal({ gift, onClose }: { gift: Gift | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { apiGet } = useApp();
  const open = !!gift;

  const { data, isLoading } = useQuery({
    queryKey: ["gift-qr", gift?.id],
    queryFn: () => apiGet(`/gifts/${gift!.id}/qr`),
    enabled: open,
  });

  const qrValue: string | undefined =
    data?.qrCode || gift?.qrCode || gift?.redemptionCode;

  return (
    <Modal visible={open} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={[styles.modalSheet, { paddingTop: insets.top + 12 }]}>
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Redeem at restaurant</Text>
              {gift && (
                <Text style={styles.modalSub} numberOfLines={1}>
                  {gift.restaurantName}
                </Text>
              )}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={24} color={Colors.light.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.qrCenter}>
            {isLoading ? (
              <View style={styles.qrPlaceholder}>
                <Spinner color={Colors.primary} />
                <Text style={styles.qrPlaceholderText}>Loading QR…</Text>
              </View>
            ) : qrValue ? (
              <View style={styles.qrCard}>
                <QRCode
                  value={qrValue}
                  size={260}
                  color={Colors.light.text}
                  backgroundColor="#fff"
                />
                {gift?.redemptionCode && (
                  <View style={styles.codeRow}>
                    <Text style={styles.codeLabel}>Code</Text>
                    <Text style={styles.codeValue}>{gift.redemptionCode}</Text>
                  </View>
                )}
                <Text style={styles.qrHint}>
                  Show this to staff to redeem
                  {gift?.expirationDate
                    ? ` · valid until ${formatDate(gift.expirationDate)}`
                    : ""}
                </Text>
              </View>
            ) : (
              <View style={styles.qrPlaceholder}>
                <Ionicons name="qr-code-outline" size={80} color={Colors.light.border} />
                <Text style={styles.qrPlaceholderText}>QR code unavailable</Text>
              </View>
            )}
          </View>

          {gift && (
            <View style={styles.modalFooter}>
              <Text style={styles.modalFooterAmount}>
                ${Number(gift.totalAmount).toFixed(2)}
              </Text>
              <Text style={styles.modalFooterItems} numberOfLines={1}>
                {formatItems(gift.items)}
              </Text>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

export default function WalletScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const { apiGet, user } = useApp();
  const [activeGift, setActiveGift] = useState<Gift | null>(null);

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["wallet-gifts", user?.id],
    queryFn: () => apiGet(`/gifts?type=received`),
    enabled: !!user,
  });

  // Filter to "unused" = paid (ready to redeem). Drop redeemed/expired/refunded/pending.
  const allGifts: Gift[] = data?.gifts || [];
  const unused = allGifts.filter((g) => g.status === "paid");

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  if (!user) {
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: topPad + 20,
            paddingBottom: tabBarHeight + (Platform.OS === "web" ? 34 : 0),
          },
        ]}
      >
        <View style={styles.emptyState}>
          <Ionicons name="wallet-outline" size={56} color={Colors.light.textMuted} />
          <Text style={styles.emptyTitle}>Sign in to view your wallet</Text>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => router.push("/(auth)/login")}
          >
            <Text style={styles.primaryBtnText}>Sign In</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: topPad + 16 }]}>
        <Text style={styles.headerTitle}>Wallet</Text>
        <Text style={styles.headerSubtitle}>
          {unused.length > 0
            ? `${unused.length} unused gift${unused.length !== 1 ? "s" : ""} ready to redeem`
            : "Your unused gift cards"}
        </Text>
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: tabBarHeight + (Platform.OS === "web" ? 34 : 24),
          gap: 14,
        }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={refetch}
            tintColor={Colors.primary}
          />
        }
      >
        {isLoading ? (
          <ActivityIndicator color={Colors.primary} style={{ marginTop: 60 }} />
        ) : unused.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="wallet-outline" size={56} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>Your wallet is empty</Text>
            <Text style={styles.emptySubtitle}>
              Gifts you receive will show up here, ready to redeem in-store
            </Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => router.push("/(tabs)/search")}
            >
              <Ionicons name="restaurant-outline" size={16} color="#fff" />
              <Text style={styles.primaryBtnText}>Browse Restaurants</Text>
            </TouchableOpacity>
          </View>
        ) : (
          unused.map((g) => (
            <WalletCard key={g.id} gift={g} onShowQr={setActiveGift} />
          ))
        )}
      </ScrollView>

      <QrModal gift={activeGift} onClose={() => setActiveGift(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 4,
  },
  headerSubtitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  list: { flex: 1 },

  // Card
  card: {
    backgroundColor: Colors.light.card,
    borderRadius: 22,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Colors.light.border,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 3,
  },
  accentBar: {
    height: 6,
    backgroundColor: Colors.primary,
  },
  cardBody: { padding: 16, gap: 12 },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  iconBg: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  restaurantName: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  occasion: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  amountWrap: {
    alignItems: "flex-end",
  },
  amountLabel: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  amount: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.light.border,
    marginVertical: 2,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  itemsText: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
    lineHeight: 20,
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  metaText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textMuted,
  },
  revealCTA: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1.5,
    borderColor: Colors.primary + "40",
    borderStyle: "dashed",
  },
  revealCTAText: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
  },

  // Empty
  emptyState: {
    alignItems: "center",
    paddingTop: 80,
    gap: 12,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    textAlign: "center",
  },
  emptySubtitle: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    textAlign: "center",
    lineHeight: 20,
    maxWidth: 300,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 24,
    marginTop: 8,
  },
  primaryBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },

  // Modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: Colors.light.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingBottom: 28,
    minHeight: "70%",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingBottom: 16,
  },
  modalTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  modalSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  qrCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 20,
  },
  qrCard: {
    backgroundColor: "#fff",
    borderRadius: 24,
    padding: 24,
    alignItems: "center",
    gap: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 6,
  },
  codeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  codeLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  codeValue: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    letterSpacing: 1.2,
  },
  qrHint: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    textAlign: "center",
    maxWidth: 260,
  },
  qrPlaceholder: { alignItems: "center", gap: 12, padding: 40 },
  qrPlaceholderText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  modalFooter: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    alignItems: "center",
    gap: 4,
  },
  modalFooterAmount: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
  },
  modalFooterItems: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    textAlign: "center",
  },
});
