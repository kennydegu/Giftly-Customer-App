import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Share,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

export default function GiftRevealScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { apiGet } = useApp();
  const [gift, setGift] = useState<any>(null);
  const [qrData, setQrData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showQr, setShowQr] = useState(false);

  useEffect(() => {
    const loadGift = async () => {
      try {
        const [giftData, qrResp] = await Promise.all([
          apiGet(`/gifts/${id}`),
          apiGet(`/gifts/${id}/qr`),
        ]);
        setGift(giftData.gift);
        setQrData(qrResp);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    if (id) loadGift();
  }, [id]);

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  const handleRevealQr = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setShowQr(true);
  };

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  if (!gift) {
    return (
      <View style={styles.loading}>
        <Text style={{ color: Colors.light.textMuted }}>Gift not found</Text>
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 16 }}>
          <Text style={{ color: Colors.primary }}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isRedeemed = gift.status === "redeemed";
  const isExpired = gift.status === "expired";

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={[styles.header, { paddingTop: topPad + 16 }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.light.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Your Gift</Text>
        </View>

        {/* Status banner */}
        {isRedeemed && (
          <View style={[styles.statusBanner, { backgroundColor: Colors.success + "20" }]}>
            <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
            <Text style={[styles.statusText, { color: Colors.success }]}>Gift Redeemed</Text>
          </View>
        )}
        {isExpired && (
          <View style={[styles.statusBanner, { backgroundColor: Colors.light.textMuted + "20" }]}>
            <Ionicons name="time-outline" size={20} color={Colors.light.textMuted} />
            <Text style={[styles.statusText, { color: Colors.light.textMuted }]}>Gift Expired</Text>
          </View>
        )}

        {/* Gift envelope reveal */}
        <View style={styles.giftCard}>
          <View style={styles.giftCardHeader}>
            <Ionicons name="gift" size={32} color={Colors.primary} />
            {gift.senderName && (
              <Text style={styles.fromText}>A gift from {gift.senderName}</Text>
            )}
          </View>

          {gift.message && (
            <View style={styles.messageBox}>
              <Text style={styles.messageLabel}>Personal message</Text>
              <Text style={styles.messageText}>"{gift.message}"</Text>
            </View>
          )}

          <View style={styles.giftDetails}>
            <Text style={styles.restaurantName}>{gift.restaurantName}</Text>
            {gift.occasion && (
              <View style={styles.occasionBadge}>
                <Text style={styles.occasionText}>{gift.occasion}</Text>
              </View>
            )}
            <View style={styles.itemsList}>
              {gift.items?.map((item: any, i: number) => (
                <View key={i} style={styles.itemRow}>
                  <Ionicons name="restaurant-outline" size={14} color={Colors.light.textMuted} />
                  <Text style={styles.itemText}>
                    {item.name}{item.quantity > 1 ? ` ×${item.quantity}` : ""}
                  </Text>
                  <Text style={styles.itemPrice}>${(item.price * item.quantity).toFixed(2)}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* QR Code section */}
        {!isRedeemed && !isExpired && (
          <View style={styles.qrSection}>
            <Text style={styles.qrTitle}>Redeem at Restaurant</Text>
            <Text style={styles.qrSubtitle}>
              Show this QR code to staff at {gift.restaurantName} to redeem your gift
            </Text>

            {!showQr ? (
              <TouchableOpacity style={styles.revealBtn} onPress={handleRevealQr} activeOpacity={0.9}>
                <Ionicons name="qr-code" size={24} color="#fff" />
                <Text style={styles.revealBtnText}>Reveal QR Code</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.qrContainer}>
                {qrData?.qrCode ? (
                  <View style={styles.qrWrapper}>
                    <QRCode
                      value={qrData.qrCode}
                      size={220}
                      color={Colors.light.text}
                      backgroundColor="#fff"
                    />
                    <Text style={styles.qrNote}>
                      Gift valid until {new Date(gift.expiresAt).toLocaleDateString()}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.qrPlaceholder}>
                    <Ionicons name="qr-code-outline" size={80} color={Colors.light.border} />
                    <Text style={styles.qrPlaceholderText}>QR code unavailable</Text>
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        <View style={{ height: insets.bottom + 24 }} />
      </ScrollView>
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
  headerTitle: { fontSize: 20, fontFamily: "Inter_700Bold", color: Colors.light.text },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    marginBottom: 4,
  },
  statusText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  giftCard: {
    margin: 20,
    backgroundColor: Colors.light.card,
    borderRadius: 24,
    padding: 24,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 6,
  },
  giftCardHeader: { alignItems: "center", marginBottom: 20 },
  fromText: {
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
    marginTop: 8,
  },
  messageBox: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderLeftWidth: 3,
    borderLeftColor: Colors.primary,
  },
  messageLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  messageText: {
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    color: Colors.light.text,
    lineHeight: 24,
    fontStyle: "italic",
  },
  giftDetails: {},
  restaurantName: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 8,
  },
  occasionBadge: {
    backgroundColor: Colors.primary + "18",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: "flex-start",
    marginBottom: 16,
  },
  occasionText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  itemsList: { gap: 8 },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  itemText: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  itemPrice: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
  },
  qrSection: {
    paddingHorizontal: 20,
    alignItems: "center",
    gap: 12,
  },
  qrTitle: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    textAlign: "center",
  },
  qrSubtitle: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    textAlign: "center",
    lineHeight: 20,
    maxWidth: 300,
  },
  revealBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 16,
    paddingHorizontal: 28,
    marginTop: 8,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  revealBtnText: { fontSize: 17, fontFamily: "Inter_700Bold", color: "#fff" },
  qrContainer: { alignItems: "center", marginTop: 8 },
  qrWrapper: {
    backgroundColor: "#fff",
    borderRadius: 24,
    padding: 24,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 6,
    gap: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  qrNote: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    textAlign: "center",
  },
  qrPlaceholder: { alignItems: "center", gap: 12, padding: 40 },
  qrPlaceholderText: { fontSize: 14, fontFamily: "Inter_400Regular", color: Colors.light.textMuted },
});
