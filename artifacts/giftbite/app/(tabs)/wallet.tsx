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
import type { GroupGiftListItem } from "@/types/group-gift";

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
  redeemedAt?: string;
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

function statusMeta(status: string): { label: string; color: string; bg: string; icon: keyof typeof Ionicons.glyphMap } {
  switch (status) {
    case "redeemed":
      return { label: "Redeemed", color: "#0E8A4F", bg: "#0E8A4F15", icon: "checkmark-circle" };
    case "expired":
      return { label: "Expired", color: "#8A6E0E", bg: "#8A6E0E15", icon: "time" };
    case "refunded":
      return { label: "Refunded", color: "#7A7A7A", bg: "#7A7A7A15", icon: "return-down-back" };
    default:
      return { label: status, color: Colors.light.textMuted, bg: Colors.light.surface, icon: "ellipse" };
  }
}

function HistoryCard({ gift }: { gift: Gift }) {
  const meta = statusMeta(gift.status);
  const dateLabel =
    gift.status === "expired" && gift.expirationDate
      ? `Expired ${formatDate(gift.expirationDate)}`
      : gift.status === "redeemed" && gift.redeemedAt
      ? `Redeemed ${formatDate(gift.redeemedAt)}`
      : gift.status === "redeemed"
      ? `Gift dated ${formatDate(gift.createdAt)}`
      : formatDate(gift.createdAt);

  return (
    <View style={[styles.card, styles.historyCard]}>
      <View style={[styles.cardBody, { gap: 10 }]}>
        <View style={styles.cardHeader}>
          <View style={[styles.iconBg, { backgroundColor: Colors.light.surface }]}>
            <Ionicons name="gift-outline" size={20} color={Colors.light.textMuted} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.restaurantName, styles.mutedText]} numberOfLines={1}>
              {gift.restaurantName}
            </Text>
            {gift.occasion && (
              <Text style={styles.occasion} numberOfLines={1}>{gift.occasion}</Text>
            )}
          </View>
          <View style={[styles.statusPill, { backgroundColor: meta.bg }]}>
            <Ionicons name={meta.icon} size={12} color={meta.color} />
            <Text style={[styles.statusPillText, { color: meta.color }]}>{meta.label}</Text>
          </View>
        </View>

        <View style={styles.row}>
          <Ionicons name="restaurant-outline" size={14} color={Colors.light.textMuted} />
          <Text style={[styles.itemsText, styles.mutedText]} numberOfLines={2}>
            {formatItems(gift.items)}
          </Text>
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Ionicons name="person-outline" size={13} color={Colors.light.textMuted} />
            <Text style={styles.metaText} numberOfLines={1}>
              From {gift.senderName || "a friend"}
            </Text>
          </View>
          <View style={styles.metaItem}>
            <Ionicons name="calendar-outline" size={13} color={Colors.light.textMuted} />
            <Text style={styles.metaText}>{dateLabel}</Text>
          </View>
          <View style={styles.metaItem}>
            <Text style={[styles.metaText, { fontFamily: "Inter_700Bold" }]}>
              ${Number(gift.totalAmount).toFixed(2)}
            </Text>
          </View>
        </View>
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
  const [tab, setTab] = useState<"active" | "history">("active");

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["wallet-gifts", user?.id],
    queryFn: () => apiGet(`/gifts?type=received`),
    enabled: !!user,
  });

  // Pull the user's group-gift pools (organized + contributed-to) for the
  // "Group Gifts" section above the Active/History tabs.
  const { data: groupGiftsData } = useQuery({
    queryKey: ["group-gifts", user?.id],
    queryFn: () => apiGet(`/group-gifts`),
    enabled: !!user,
  });
  const groupGifts = groupGiftsData?.groupGifts || [];
  const [groupGiftsCollapsed, setGroupGiftsCollapsed] = useState(false);

  // Active = paid (ready to redeem). History = redeemed or expired.
  const allGifts: Gift[] = data?.gifts || [];
  const unused = allGifts.filter((g) => g.status === "paid");
  const history = allGifts
    .filter((g) => g.status === "redeemed" || g.status === "expired")
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

  const switchTab = (next: "active" | "history") => {
    if (next !== tab) {
      Haptics.selectionAsync();
      setTab(next);
    }
  };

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
          {tab === "active"
            ? unused.length > 0
              ? `${unused.length} unused gift${unused.length !== 1 ? "s" : ""} ready to redeem`
              : "Your unused gift cards"
            : history.length > 0
            ? `${history.length} past gift${history.length !== 1 ? "s" : ""}`
            : "Past gifts you've redeemed"}
        </Text>

        <View style={styles.tabBar}>
          <TouchableOpacity
            style={[styles.tabBtn, tab === "active" && styles.tabBtnActive]}
            onPress={() => switchTab("active")}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.tabBtnText,
                tab === "active" && styles.tabBtnTextActive,
              ]}
            >
              Active
            </Text>
            {unused.length > 0 && (
              <View
                style={[
                  styles.tabBadge,
                  tab === "active" && styles.tabBadgeActive,
                ]}
              >
                <Text
                  style={[
                    styles.tabBadgeText,
                    tab === "active" && styles.tabBadgeTextActive,
                  ]}
                >
                  {unused.length}
                </Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, tab === "history" && styles.tabBtnActive]}
            onPress={() => switchTab("history")}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.tabBtnText,
                tab === "history" && styles.tabBtnTextActive,
              ]}
            >
              History
            </Text>
            {history.length > 0 && (
              <View
                style={[
                  styles.tabBadge,
                  tab === "history" && styles.tabBadgeActive,
                ]}
              >
                <Text
                  style={[
                    styles.tabBadgeText,
                    tab === "history" && styles.tabBadgeTextActive,
                  ]}
                >
                  {history.length}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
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
        {groupGifts.length > 0 && (
          <View style={styles.groupGiftsSection}>
            <TouchableOpacity
              style={styles.groupGiftsHeaderRow}
              onPress={() => {
                Haptics.selectionAsync();
                setGroupGiftsCollapsed((v) => !v);
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.groupGiftsHeader}>
                Group Gifts · {groupGifts.length}
              </Text>
              <Ionicons
                name={groupGiftsCollapsed ? "chevron-down" : "chevron-up"}
                size={18}
                color={Colors.primary}
              />
            </TouchableOpacity>
            {!groupGiftsCollapsed && (groupGifts as GroupGiftListItem[]).map((gg) => {
              const target = Number(gg.targetAmount || 0);
              const collected = Number(gg.collectedAmount || 0);
              const pct = target > 0 ? Math.min(100, Math.round((collected / target) * 100)) : 0;
              const isOrganizer = gg.role === "organizer";
              const statusLabel =
                gg.status === "open" ? "Collecting"
                : gg.status === "funded" ? "Funded"
                : gg.status === "sent" ? "Sent"
                : gg.status === "cancelled" ? "Cancelled"
                : gg.status === "expired" ? "Expired"
                : gg.status;
              return (
                <TouchableOpacity
                  key={gg.id}
                  style={styles.groupGiftCard}
                  onPress={() => {
                    Haptics.selectionAsync();
                    if (isOrganizer) {
                      router.push({ pathname: "/group-gift-share", params: { shareCode: gg.shareCode } });
                    } else {
                      router.push({ pathname: "/group-gift/[shareCode]", params: { shareCode: gg.shareCode } });
                    }
                  }}
                  activeOpacity={0.85}
                >
                  <View style={styles.groupGiftHeader}>
                    <View style={[styles.iconBg, { backgroundColor: Colors.primary + "15" }]}>
                      <Ionicons name="people" size={20} color={Colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.groupGiftTitle} numberOfLines={1}>
                        {gg.restaurantName}
                      </Text>
                      <Text style={styles.groupGiftSub} numberOfLines={1}>
                        {isOrganizer
                          ? `For ${gg.recipientName || "a friend"}`
                          : `Started by ${gg.organizer?.name || "a friend"}`}
                      </Text>
                    </View>
                    <View style={styles.groupGiftRolePill}>
                      <Text style={styles.groupGiftRolePillText}>
                        {(isOrganizer ? "You · " : "Joined · ") + statusLabel}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.groupGiftProgressRow}>
                    <Text style={styles.groupGiftAmount}>
                      ${collected.toFixed(2)}
                      <Text style={styles.groupGiftAmountSub}> of ${target.toFixed(2)}</Text>
                    </Text>
                    <Text style={styles.groupGiftMeta}>
                      {pct}% · {gg.contributorCount} {gg.contributorCount === 1 ? "friend" : "friends"}
                    </Text>
                  </View>
                  <View style={styles.groupGiftTrack}>
                    <View style={[styles.groupGiftFill, { width: `${pct}%` }]} />
                  </View>
                  <View style={styles.groupGiftActions}>
                    {isOrganizer ? (
                      <>
                        <View style={styles.groupGiftActionPill}>
                          <Ionicons name="share-outline" size={13} color={Colors.primary} />
                          <Text style={styles.groupGiftActionText}>Share</Text>
                        </View>
                        {collected > 0 && (
                          <View style={[styles.groupGiftActionPill, { backgroundColor: Colors.success + "15" }]}>
                            <Ionicons name="send" size={13} color={Colors.success} />
                            <Text style={[styles.groupGiftActionText, { color: Colors.success }]}>
                              Send Now
                            </Text>
                          </View>
                        )}
                      </>
                    ) : (
                      <View style={styles.groupGiftActionPill}>
                        <Ionicons name="cash-outline" size={13} color={Colors.primary} />
                        <Text style={styles.groupGiftActionText}>
                          You chipped in ${Number(gg.myContribution || 0).toFixed(2)}
                        </Text>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {isLoading ? (
          <ActivityIndicator color={Colors.primary} style={{ marginTop: 60 }} />
        ) : tab === "active" ? (
          unused.length === 0 ? (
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
          )
        ) : history.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="time-outline" size={56} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>No past gifts yet</Text>
            <Text style={styles.emptySubtitle}>
              Gifts you've redeemed or that expired will appear here
            </Text>
          </View>
        ) : (
          history.map((g) => <HistoryCard key={g.id} gift={g} />)
        )}
      </ScrollView>

      <QrModal gift={activeGift} onClose={() => setActiveGift(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  groupGiftsSection: {
    backgroundColor: Colors.primary + "08",
    borderWidth: 1,
    borderColor: Colors.primary + "22",
    borderRadius: 16,
    padding: 14,
    gap: 10,
    marginBottom: 6,
  },
  groupGiftsHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  groupGiftsHeader: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  groupGiftCard: {
    backgroundColor: "#fff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
    gap: 8,
  },
  groupGiftHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  groupGiftTitle: { fontSize: 15, fontFamily: "Inter_700Bold", color: Colors.light.text },
  groupGiftSub: { fontSize: 12, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary, marginTop: 2 },
  groupGiftRolePill: {
    backgroundColor: Colors.primary + "15",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  groupGiftRolePillText: { fontSize: 11, fontFamily: "Inter_700Bold", color: Colors.primary },
  groupGiftProgressRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  groupGiftAmount: { fontSize: 16, fontFamily: "Inter_700Bold", color: Colors.primary },
  groupGiftAmountSub: { fontSize: 12, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary },
  groupGiftMeta: { fontSize: 11, fontFamily: "Inter_600SemiBold", color: Colors.light.textMuted },
  groupGiftTrack: { height: 8, backgroundColor: Colors.light.surface, borderRadius: 4, overflow: "hidden" },
  groupGiftFill: { height: "100%", backgroundColor: Colors.primary },
  groupGiftActions: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  groupGiftActionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.primary + "15",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  groupGiftActionText: { fontSize: 11, fontFamily: "Inter_700Bold", color: Colors.primary },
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

  // Tabs
  tabBar: {
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
    backgroundColor: Colors.light.surface,
    borderRadius: 12,
    padding: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9,
  },
  tabBtnActive: {
    backgroundColor: "#fff",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  tabBtnText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
  },
  tabBtnTextActive: {
    color: Colors.light.text,
  },
  tabBadge: {
    minWidth: 20,
    paddingHorizontal: 6,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.light.border,
    alignItems: "center",
    justifyContent: "center",
  },
  tabBadgeActive: {
    backgroundColor: Colors.primary,
  },
  tabBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    color: Colors.light.textMuted,
  },
  tabBadgeTextActive: {
    color: "#fff",
  },

  // History card
  historyCard: {
    opacity: 0.78,
    backgroundColor: Colors.light.surface,
  },
  mutedText: {
    color: Colors.light.textMuted,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  statusPillText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    textTransform: "uppercase",
    letterSpacing: 0.4,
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
