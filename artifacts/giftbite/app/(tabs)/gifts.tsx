import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Platform,
  Alert,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

const STATUS_COLORS: Record<string, string> = {
  scheduled: Colors.primary,
  pending: Colors.warning,
  paid: Colors.accent,
  redeemed: Colors.success,
  expired: Colors.light.textMuted,
  refunded: Colors.light.textMuted,
};

const STATUS_LABELS: Record<string, string> = {
  scheduled: "Scheduled",
  pending: "Pending",
  paid: "Ready to Redeem",
  redeemed: "Redeemed",
  expired: "Expired",
  refunded: "Refunded",
};

interface Gift {
  id: string;
  restaurantName: string;
  occasion?: string;
  items: { name: string; quantity: number }[];
  subtotal: number;
  totalAmount: number;
  status: string;
  createdAt: string;
  scheduledFor?: string;
  recipientPhone?: string;
  senderName?: string;
  thankYouSentAt?: string;
  thankYouMediaType?: "photo" | "video" | null;
  thankYouText?: string;
}

function formatScheduledLabel(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function GiftCard({ gift, type }: { gift: Gift; type: "sent" | "received" }) {
  const { apiPost } = useApp();
  const queryClient = useQueryClient();
  const [cancelling, setCancelling] = useState(false);
  const statusColor = STATUS_COLORS[gift.status] || Colors.light.textMuted;
  const baseLabel = STATUS_LABELS[gift.status] || gift.status;
  const scheduledLabel =
    gift.status === "scheduled" ? formatScheduledLabel(gift.scheduledFor) : null;
  const statusLabel = scheduledLabel ? `${baseLabel} · ${scheduledLabel}` : baseLabel;

  // Senders can cancel their scheduled birthday gifts before delivery — we
  // refund the Stripe charge and the worker no-ops. Recipients see no cancel
  // affordance (they shouldn't even know about a scheduled gift yet).
  const canCancel = type === "sent" && gift.status === "scheduled";

  const handleCancel = () => {
    if (cancelling) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const doCancel = async () => {
      setCancelling(true);
      try {
        await apiPost(`/gifts/${gift.id}/cancel`, {});
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await queryClient.invalidateQueries({ queryKey: ["gifts"] });
      } catch (e: any) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert("Couldn't cancel gift", e?.message || "Please try again.");
      } finally {
        setCancelling(false);
      }
    };
    Alert.alert(
      "Cancel scheduled gift?",
      `We'll refund $${gift.totalAmount.toFixed(2)} to your original payment method. The recipient won't be notified.`,
      [
        { text: "Keep gift", style: "cancel" },
        { text: "Cancel & refund", style: "destructive", onPress: doCancel },
      ],
    );
  };

  return (
    <TouchableOpacity
      style={styles.giftCard}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        // Always allow tapping into the detail view — recipients can reveal QR
        // or send a thank-you, senders can view a thank-you they've received,
        // and senders of scheduled gifts can cancel from the detail screen.
        if (
          gift.status === "paid" ||
          gift.status === "redeemed" ||
          gift.thankYouSentAt ||
          (type === "sent" && gift.status === "scheduled")
        ) {
          router.push({ pathname: "/gift-reveal/[id]", params: { id: gift.id } });
        }
      }}
      activeOpacity={0.9}
    >
      <View style={styles.giftCardHeader}>
        <View style={[styles.giftIconBg, { backgroundColor: Colors.primary + "15" }]}>
          <Ionicons name="gift" size={22} color={Colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.restaurantName}>{gift.restaurantName}</Text>
          {gift.occasion && (
            <Text style={styles.occasion}>{gift.occasion}</Text>
          )}
        </View>
        <View style={[styles.statusBadge, { backgroundColor: statusColor + "20" }]}>
          <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
        </View>
      </View>

      <View style={styles.giftDetails}>
        <Text style={styles.itemsText} numberOfLines={2}>
          {gift.items.map((i) => `${i.name}${i.quantity > 1 ? ` x${i.quantity}` : ""}`).join(", ")}
        </Text>
        <View style={styles.giftFooter}>
          <Text style={styles.amount}>${gift.totalAmount.toFixed(2)}</Text>
          <Text style={styles.date}>
            {new Date(gift.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
          </Text>
        </View>
      </View>

      {type === "received" && gift.status === "paid" && (
        <View style={styles.redeemCTA}>
          <Ionicons name="qr-code" size={16} color={Colors.primary} />
          <Text style={styles.redeemCTAText}>Tap to reveal your gift</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
        </View>
      )}

      {type === "received" && gift.status === "redeemed" && !gift.thankYouSentAt && (
        <View style={styles.thankCTA}>
          <Ionicons name="heart-outline" size={16} color={Colors.primary} />
          <Text style={styles.redeemCTAText}>Tap to send a thank-you</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
        </View>
      )}

      {canCancel && (
        <TouchableOpacity
          style={styles.cancelCTA}
          onPress={(e) => {
            e.stopPropagation?.();
            handleCancel();
          }}
          disabled={cancelling}
          activeOpacity={0.8}
        >
          {cancelling ? (
            <ActivityIndicator color={Colors.error} size="small" />
          ) : (
            <>
              <Ionicons name="close-circle-outline" size={16} color={Colors.error} />
              <Text style={styles.cancelCTAText}>Cancel scheduled gift</Text>
            </>
          )}
        </TouchableOpacity>
      )}

      {gift.thankYouSentAt && (
        <View style={styles.thankReceivedCTA}>
          <Text style={{ fontSize: 14 }}>💌</Text>
          <Text style={styles.thankReceivedCTAText}>
            {type === "sent" ? "Thank-you received" : "Thank-you sent"}
          </Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
        </View>
      )}
    </TouchableOpacity>
  );
}

export default function GiftsScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const { apiGet, user } = useApp();
  const [tab, setTab] = useState<"sent" | "received">("received");

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["gifts", tab, user?.id],
    queryFn: () => apiGet(`/gifts?type=${tab}`),
    enabled: !!user,
  });

  const gifts: Gift[] = data?.gifts || [];
  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  if (!user) {
    return (
      <View style={[styles.container, { paddingTop: topPad + 20, paddingBottom: tabBarHeight + (Platform.OS === "web" ? 34 : 0) }]}>
        <View style={styles.emptyState}>
          <Ionicons name="gift-outline" size={56} color={Colors.light.textMuted} />
          <Text style={styles.emptyTitle}>Sign in to view gifts</Text>
          <TouchableOpacity
            style={styles.signInBtn}
            onPress={() => router.push("/(auth)/login")}
          >
            <Text style={styles.signInBtnText}>Sign In</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: topPad + 16 }]}>
        <Text style={styles.headerTitle}>Your Gifts</Text>
        <View style={styles.tabs}>
          <TouchableOpacity
            style={[styles.tabBtn, tab === "received" && styles.tabBtnActive]}
            onPress={() => setTab("received")}
          >
            <Text style={[styles.tabBtnText, tab === "received" && styles.tabBtnTextActive]}>
              Received
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, tab === "sent" && styles.tabBtnActive]}
            onPress={() => setTab("sent")}
          >
            <Text style={[styles.tabBtnText, tab === "sent" && styles.tabBtnTextActive]}>
              Sent
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: tabBarHeight + (Platform.OS === "web" ? 34 : 24),
          gap: 12,
        }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={isLoading} onRefresh={refetch} tintColor={Colors.primary} />
        }
      >
        {isLoading ? (
          <ActivityIndicator color={Colors.primary} style={{ marginTop: 60 }} />
        ) : gifts.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons
              name={tab === "sent" ? "send-outline" : "gift-outline"}
              size={56}
              color={Colors.light.textMuted}
            />
            <Text style={styles.emptyTitle}>
              {tab === "sent" ? "No gifts sent yet" : "No gifts received yet"}
            </Text>
            <Text style={styles.emptySubtitle}>
              {tab === "sent"
                ? "Browse restaurants and send your first gift"
                : "Your received gifts will appear here"}
            </Text>
            {tab === "sent" && (
              <TouchableOpacity
                style={styles.browseBtn}
                onPress={() => router.push("/(tabs)/search")}
              >
                <Ionicons name="restaurant-outline" size={16} color="#fff" />
                <Text style={styles.browseBtnText}>Browse Restaurants</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <>
            <Text style={styles.count}>{gifts.length} gift{gifts.length !== 1 ? "s" : ""}</Text>
            {gifts.map((g) => (
              <GiftCard key={g.id} gift={g} type={tab} />
            ))}
          </>
        )}
      </ScrollView>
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
    marginBottom: 16,
  },
  tabs: {
    flexDirection: "row",
    backgroundColor: Colors.light.surface,
    borderRadius: 12,
    padding: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: "center",
  },
  tabBtnActive: { backgroundColor: "#fff", shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 4, elevation: 2 },
  tabBtnText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textMuted,
  },
  tabBtnTextActive: {
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  list: { flex: 1 },
  count: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textMuted,
    marginTop: 16,
  },
  giftCard: {
    backgroundColor: Colors.light.card,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  giftCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 12,
  },
  giftIconBg: {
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
    marginBottom: 2,
  },
  occasion: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  giftDetails: {},
  itemsText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    lineHeight: 20,
    marginBottom: 10,
  },
  giftFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  amount: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  date: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  redeemCTA: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.primary + "40",
  },
  redeemCTAText: {
    flex: 1,
    textAlign: "center",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  thankCTA: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 12,
    backgroundColor: Colors.primary + "10",
    borderRadius: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.primary + "40",
  },
  cancelCTA: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 12,
    backgroundColor: Colors.error + "10",
    borderRadius: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.error + "40",
  },
  cancelCTAText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.error,
  },
  thankReceivedCTA: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 12,
    backgroundColor: Colors.primary + "12",
    borderRadius: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.primary + "30",
  },
  thankReceivedCTAText: {
    flex: 1,
    textAlign: "center",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
  },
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
  },
  browseBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 24,
    marginTop: 8,
  },
  browseBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  signInBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 32,
    marginTop: 16,
  },
  signInBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
});
