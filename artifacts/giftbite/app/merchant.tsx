import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Platform,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";
import { QRScannerOverlay, ScanResult } from "@/components/QRScannerOverlay";

function formatGiftItems(items: any[] | undefined): string {
  if (!Array.isArray(items) || items.length === 0) return "Gift redeemed!";
  return items.map((i) => (typeof i === "object" && i?.name ? i.name : String(i))).join(", ");
}

export default function MerchantScreen() {
  const insets = useSafeAreaInsets();
  const { apiGet, apiPost, user } = useApp();
  const [qrInput, setQrInput] = useState("");
  const [validating, setValidating] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [showScanner, setShowScanner] = useState(false);

  const { data: dashboardData, isLoading } = useQuery({
    queryKey: ["merchant-dashboard", user?.id],
    queryFn: () => apiGet("/merchant/dashboard"),
    enabled: !!user,
  });

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  const redeemCode = async (code: string): Promise<ScanResult> => {
    try {
      const resp = await apiPost("/gifts/redeem", { qrCode: code });
      setResult({ success: true, gift: resp.gift });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return { success: true, message: formatGiftItems(resp.gift?.items) };
    } catch (e: any) {
      const msg = e.message || "Invalid or already redeemed QR code";
      setResult({ success: false, error: msg });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return { success: false, message: msg };
    }
  };

  const handleValidate = async (directCode?: string) => {
    const code = typeof directCode === "string" ? directCode.trim() : qrInput.trim();
    if (!code) return;
    setValidating(true);
    setResult(null);
    await redeemCode(code);
    setValidating(false);
  };

  const dashboard = dashboardData?.dashboard;

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: topPad + 16 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={Colors.light.text} />
        </TouchableOpacity>
        <View>
          <Text style={styles.headerTitle}>Merchant Dashboard</Text>
          <Text style={styles.headerSubtitle}>Validate gift QR codes</Text>
        </View>
        <View style={styles.merchantBadge}>
          <Ionicons name="storefront" size={18} color={Colors.primary} />
        </View>
      </View>

      {/* Stats */}
      {dashboard && (
        <View style={styles.statsRow}>
          {[
            { label: "Pending Gifts", value: dashboard.pendingGifts || 0, icon: "hourglass-outline", color: Colors.warning },
            { label: "Redeemed Today", value: dashboard.redeemedToday || 0, icon: "checkmark-circle-outline", color: Colors.success },
            { label: "Total Revenue", value: `$${(dashboard.totalRevenue || 0).toFixed(0)}`, icon: "cash-outline", color: Colors.primary },
          ].map((stat, i) => (
            <View key={i} style={styles.statCard}>
              <Ionicons name={stat.icon as any} size={22} color={stat.color} />
              <Text style={[styles.statValue, { color: stat.color }]}>{stat.value}</Text>
              <Text style={styles.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>
      )}

      {/* QR Validator */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Validate QR Code</Text>
        <Text style={styles.sectionSubtitle}>
          Scan the customer's gift QR code or paste it manually below.
        </Text>

        {Platform.OS !== "web" && (
          <TouchableOpacity
            style={styles.scanBtn}
            onPress={() => {
              setResult(null);
              setShowScanner(true);
            }}
          >
            <Ionicons name="qr-code-outline" size={22} color="#fff" />
            <Text style={styles.scanBtnText}>Scan QR Code</Text>
          </TouchableOpacity>
        )}

        <View style={styles.qrInputRow}>
          <TextInput
            style={styles.qrInput}
            value={qrInput}
            onChangeText={setQrInput}
            placeholder="Or paste QR code here..."
            placeholderTextColor={Colors.light.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TouchableOpacity
            style={[styles.validateBtn, (!qrInput || validating) && styles.validateBtnDisabled]}
            onPress={() => handleValidate()}
            disabled={!qrInput || validating}
          >
            {validating ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Ionicons name="checkmark" size={20} color="#fff" />
            )}
          </TouchableOpacity>
        </View>

        {/* Result */}
        {result && (
          <View style={[styles.resultCard, result.success ? styles.resultSuccess : styles.resultError]}>
            <Ionicons
              name={result.success ? "checkmark-circle" : "close-circle"}
              size={28}
              color={result.success ? Colors.success : Colors.error}
            />
            <View style={{ flex: 1 }}>
              {result.success ? (
                <>
                  <Text style={[styles.resultTitle, { color: Colors.success }]}>Gift Redeemed!</Text>
                  {result.gift && (
                    <>
                      <Text style={styles.resultDetail}>
                        {result.gift.items?.map((i: any) => i.name).join(", ")}
                      </Text>
                      {result.gift.message && (
                        <Text style={styles.resultMessage}>"{result.gift.message}"</Text>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  <Text style={[styles.resultTitle, { color: Colors.error }]}>Invalid QR Code</Text>
                  <Text style={styles.resultDetail}>{result.error}</Text>
                </>
              )}
            </View>
          </View>
        )}
      </View>

      {/* Recent redemptions */}
      {dashboard?.recentRedemptions?.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Recent Redemptions</Text>
          {dashboard.recentRedemptions.map((r: any, i: number) => (
            <View key={i} style={styles.redemptionRow}>
              <View style={styles.redemptionIcon}>
                <Ionicons name="checkmark-circle" size={18} color={Colors.success} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.redemptionItems} numberOfLines={1}>{r.items?.join(", ")}</Text>
                <Text style={styles.redemptionDate}>
                  {new Date(r.redeemedAt).toLocaleString()}
                </Text>
              </View>
              <Text style={styles.redemptionAmount}>${r.amount?.toFixed(2)}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Not a merchant notice */}
      {!user && (
        <View style={styles.noMerchantNote}>
          <Ionicons name="information-circle-outline" size={20} color={Colors.light.textMuted} />
          <Text style={styles.noMerchantText}>
            Sign in with a merchant account to see dashboard data
          </Text>
        </View>
      )}

      <QRScannerOverlay
        visible={showScanner}
        onClose={() => setShowScanner(false)}
        onScan={async (code) => {
          setQrInput(code.trim());
          return redeemCode(code.trim());
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 12,
  },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 22, fontFamily: "Inter_700Bold", color: Colors.light.text },
  headerSubtitle: { fontSize: 14, fontFamily: "Inter_400Regular", color: Colors.light.textSecondary },
  merchantBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.primary + "15",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: "auto",
  },
  statsRow: {
    flexDirection: "row",
    paddingHorizontal: 20,
    gap: 12,
    marginBottom: 4,
  },
  statCard: {
    flex: 1,
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    padding: 14,
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  statValue: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  statLabel: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    textAlign: "center",
  },
  section: {
    paddingHorizontal: 20,
    paddingVertical: 20,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    marginTop: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 6,
  },
  sectionSubtitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginBottom: 14,
    lineHeight: 18,
  },
  qrInputRow: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
  },
  qrInput: {
    flex: 1,
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    height: 52,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.text,
  },
  validateBtn: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  validateBtnDisabled: { opacity: 0.5 },
  scanBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 14,
    marginBottom: 12,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  scanBtnText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  resultCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 16,
    padding: 16,
    marginTop: 14,
    borderWidth: 1.5,
  },
  resultSuccess: {
    backgroundColor: Colors.success + "10",
    borderColor: Colors.success + "40",
  },
  resultError: {
    backgroundColor: Colors.error + "10",
    borderColor: Colors.error + "40",
  },
  resultTitle: { fontSize: 16, fontFamily: "Inter_700Bold", marginBottom: 4 },
  resultDetail: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
  },
  resultMessage: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    fontStyle: "italic",
    marginTop: 4,
  },
  redemptionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  redemptionIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.success + "15",
    alignItems: "center",
    justifyContent: "center",
  },
  redemptionItems: { fontSize: 14, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  redemptionDate: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted },
  redemptionAmount: { fontSize: 16, fontFamily: "Inter_700Bold", color: Colors.light.text },
  noMerchantNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  noMerchantText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    flex: 1,
    lineHeight: 18,
  },
});
