import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Platform,
  Share,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";
import type { GroupGiftDetail } from "@/types/group-gift";

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === "string") return m;
  }
  return "Please try again.";
}

// Build the shareable links. The custom-scheme `giftly://` is the primary
// link so a recipient who already has the app lands on the contribution
// screen instantly; the HTTPS link is a fallback so a recipient without
// the app can still tap through (the marketing site routes them to the
// install page or the in-browser experience).
function buildShareLinks(shareCode: string): { primary: string; fallback: string } {
  return {
    primary: `giftly://group-gift/${shareCode}`,
    fallback: `https://giftly.app/group-gift/${shareCode}`,
  };
}

export default function GroupGiftShareScreen() {
  const { shareCode } = useLocalSearchParams<{ shareCode: string }>();
  const insets = useSafeAreaInsets();
  const { apiGet, apiPost, apiDelete } = useApp();
  const qc = useQueryClient();

  // Organizer view loads the authorized detail endpoint (by share code we
  // first need to look up the id; we use the contributor share endpoint
  // only for contributors). Organizer always lands here from the create
  // flow, so we have shareCode but want the full detail. We fetch list
  // and pick the matching one.
  const { data, isLoading } = useQuery<{ groupGifts: GroupGiftDetail[] }>({
    queryKey: ["group-gifts", "for-share", shareCode],
    queryFn: () => apiGet(`/group-gifts`),
    enabled: !!shareCode,
    refetchInterval: 8000, // live progress while the organizer waits
  });
  const g: GroupGiftDetail | undefined = data?.groupGifts.find(
    (gg) => gg.shareCode === shareCode,
  );

  const finalizeMut = useMutation({
    mutationFn: () => apiPost(`/group-gifts/${g?.id}/finalize`, {}),
    onSuccess: () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      qc.invalidateQueries({ queryKey: ["group-gifts"] });
      qc.invalidateQueries({ queryKey: ["wallet-gifts"] });
      Alert.alert("Sent!", "Your group gift is on its way to the recipient.");
      router.replace("/(tabs)/wallet");
    },
    onError: (e: unknown) => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Couldn't send", errorMessage(e));
    },
  });

  const cancelMut = useMutation({
    mutationFn: () => apiDelete(`/group-gifts/${g?.id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["group-gifts"] });
      router.replace("/(tabs)/wallet");
    },
    onError: (e: unknown) => {
      Alert.alert("Couldn't cancel", errorMessage(e));
    },
  });

  const target = Number(g?.targetAmount || 0);
  const collected = Number(g?.collectedAmount || 0);
  const pct = target > 0 ? Math.min(100, Math.round((collected / target) * 100)) : 0;
  const links = shareCode ? buildShareLinks(String(shareCode)) : null;
  const url = links?.primary || "";

  const handleShare = async () => {
    if (!links) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      // Include both links in the message body so the recipient can tap
      // whichever works for them. Pass the HTTPS fallback as `url` so
      // iMessage/SMS link previews resolve to a real web page.
      await Share.share({
        message:
          `Chip in for a group gift at ${g?.restaurantName} on Giftly!\n\n` +
          `Open in app: ${links.primary}\n` +
          `Or tap: ${links.fallback}`,
        url: links.fallback,
      });
    } catch {}
  };

  const handleFinalize = () => {
    if (!g) return;
    if (collected <= 0) {
      Alert.alert("No contributions yet", "Share the link first so friends can chip in.");
      return;
    }
    const message = collected < target
      ? `You've collected $${collected.toFixed(2)} of $${target.toFixed(2)}. Send the gift now anyway?`
      : `You've reached the target! Send the gift now?`;
    Alert.alert("Send Gift", message, [
      { text: "Not yet", style: "cancel" },
      { text: "Send Now", onPress: () => finalizeMut.mutate() },
    ]);
  };

  const handleCancel = () => {
    Alert.alert(
      "Cancel pool?",
      "This closes the pool to new contributions. Existing contributions are non-refundable in v1.",
      [
        { text: "Keep open", style: "cancel" },
        { text: "Cancel pool", style: "destructive", onPress: () => cancelMut.mutate() },
      ],
    );
  };

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  if (isLoading || !g) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  const finalized = g.status === "sent";
  const cancelled = g.status === "cancelled";
  const closed = finalized || cancelled;

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.header, { paddingTop: topPad + 16 }]}>
          <TouchableOpacity onPress={() => router.replace("/(tabs)/wallet")} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.light.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Group Gift</Text>
        </View>

        <View style={styles.heroCard}>
          <View style={styles.heroIcon}>
            <Ionicons name="people" size={28} color="#fff" />
          </View>
          <Text style={styles.heroTitle}>{g.restaurantName}</Text>
          {g.recipientName && (
            <Text style={styles.heroSub}>For {g.recipientName}</Text>
          )}
          <View style={styles.progressRow}>
            <Text style={styles.progressNums}>
              <Text style={styles.progressBig}>${collected.toFixed(2)}</Text>
              <Text style={styles.progressSmall}> of ${target.toFixed(2)}</Text>
            </Text>
            <Text style={styles.progressMeta}>
              {pct}% · {g.contributorCount} {g.contributorCount === 1 ? "friend" : "friends"}
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${pct}%` }]} />
          </View>
        </View>

        {!closed && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Share this link</Text>
            <View style={styles.linkBox}>
              <Text style={styles.linkText} numberOfLines={1}>{url}</Text>
            </View>
            <TouchableOpacity
              style={styles.shareBtn}
              onPress={handleShare}
              activeOpacity={0.9}
            >
              <Ionicons name="share-outline" size={20} color="#fff" />
              <Text style={styles.shareBtnText}>Share with friends</Text>
            </TouchableOpacity>
            <Text style={styles.hint}>
              Anyone with the link can chip in. They'll need a Giftly account to pay.
            </Text>
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Contributors</Text>
          {g.contributors?.length ? (
            g.contributors.map((c) => (
              <View key={c.id} style={styles.contribRow}>
                <View style={styles.contribAvatar}>
                  <Ionicons name="person" size={14} color={Colors.primary} />
                </View>
                <Text style={styles.contribName}>{c.name || "A friend"}</Text>
                <Text style={styles.contribAmount}>${c.amount.toFixed(2)}</Text>
              </View>
            ))
          ) : (
            <Text style={styles.hint}>No contributions yet — share the link to get started.</Text>
          )}
        </View>

        {finalized && (
          <View style={styles.statusBanner}>
            <Ionicons name="checkmark-circle" size={18} color={Colors.success} />
            <Text style={styles.statusBannerText}>Gift sent! Check your wallet for details.</Text>
          </View>
        )}
        {cancelled && (
          <View style={[styles.statusBanner, { backgroundColor: Colors.light.surface }]}>
            <Ionicons name="close-circle" size={18} color={Colors.light.textMuted} />
            <Text style={styles.statusBannerText}>This pool was cancelled.</Text>
          </View>
        )}
      </ScrollView>

      {!closed && (
        <View
          style={[
            styles.cta,
            { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 16) },
          ]}
        >
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={handleCancel}
            disabled={cancelMut.isPending}
            activeOpacity={0.85}
          >
            <Text style={styles.cancelBtnText}>Cancel pool</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.finalizeBtn,
              (finalizeMut.isPending || collected <= 0) && styles.finalizeBtnDisabled,
            ]}
            onPress={handleFinalize}
            disabled={finalizeMut.isPending || collected <= 0}
            activeOpacity={0.9}
          >
            {finalizeMut.isPending ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="send" size={18} color="#fff" />
                <Text style={styles.finalizeBtnText}>Send Gift Now</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 12,
  },
  backBtn: { padding: 4 },
  headerTitle: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  heroCard: {
    margin: 20,
    marginTop: 4,
    padding: 20,
    borderRadius: 18,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: "center",
    gap: 8,
  },
  heroIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  heroTitle: { fontSize: 20, fontFamily: "Inter_700Bold", color: Colors.light.text },
  heroSub: { fontSize: 14, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary },
  progressRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    width: "100%",
    marginTop: 12,
  },
  progressNums: { fontSize: 14, color: Colors.light.textSecondary },
  progressBig: { fontSize: 22, fontFamily: "Inter_700Bold", color: Colors.primary },
  progressSmall: { fontSize: 14, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary },
  progressMeta: { fontSize: 12, fontFamily: "Inter_600SemiBold", color: Colors.light.textMuted },
  progressTrack: {
    width: "100%",
    height: 10,
    backgroundColor: Colors.light.surface,
    borderRadius: 5,
    overflow: "hidden",
    marginTop: 8,
  },
  progressFill: { height: "100%", backgroundColor: Colors.primary },
  section: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20, gap: 10 },
  sectionLabel: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    color: Colors.light.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  linkBox: {
    backgroundColor: Colors.light.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  linkText: { fontSize: 13, fontFamily: "Inter_500Medium", color: Colors.light.text },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 14,
  },
  shareBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },
  hint: { fontSize: 12, color: Colors.light.textSecondary, lineHeight: 17 },
  contribRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  contribAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.primary + "1A",
    alignItems: "center",
    justifyContent: "center",
  },
  contribName: { flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  contribAmount: { fontSize: 14, fontFamily: "Inter_700Bold", color: Colors.primary },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    margin: 20,
    padding: 14,
    borderRadius: 12,
    backgroundColor: Colors.success + "15",
  },
  statusBannerText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  cta: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: Colors.light.background,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    flexDirection: "row",
    gap: 10,
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  cancelBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold", color: Colors.light.textSecondary },
  finalizeBtn: {
    flex: 1,
    backgroundColor: Colors.success,
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  finalizeBtnDisabled: { opacity: 0.6 },
  finalizeBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },
});
