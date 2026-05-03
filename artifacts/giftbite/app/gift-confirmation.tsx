import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  Animated,
  ScrollView,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import * as Haptics from "expo-haptics";
import { useApp } from "@/context/AppContext";

export default function GiftConfirmationScreen() {
  const { giftId } = useLocalSearchParams<{ giftId: string }>();
  const insets = useSafeAreaInsets();
  const { apiGet } = useApp();
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);
  const scaleAnim = useRef(new Animated.Value(0)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!giftId) return;
    apiGet(`/gifts/${giftId}`)
      .then((d) => setScheduledFor(d?.gift?.scheduledFor || null))
      .catch(() => {});
  }, [giftId]);

  const scheduledLabel = scheduledFor
    ? new Date(scheduledFor).toLocaleDateString("en-US", { month: "long", day: "numeric" })
    : null;

  useEffect(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    Animated.sequence([
      Animated.spring(scaleAnim, {
        toValue: 1,
        tension: 60,
        friction: 8,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
    ]).start();
  }, []);

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: topPad + 24,
            paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 24),
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.content}>
          <Animated.View style={[styles.successIcon, { transform: [{ scale: scaleAnim }] }]}>
            <View style={styles.successIconOuter}>
              <View style={styles.successIconInner}>
                <Ionicons name="gift" size={52} color="#fff" />
              </View>
            </View>
          </Animated.View>

          <Animated.View style={{ opacity: opacityAnim, alignItems: "center" }}>
            <Text style={styles.title}>
              {scheduledLabel ? "Gift Scheduled!" : "Gift Sent!"}
            </Text>
            <Text style={styles.subtitle}>
              {scheduledLabel
                ? `Scheduled for ${scheduledLabel}. We'll text them on the morning of their birthday with a link to reveal their gift.`
                : "Your food gift is on its way. We've sent an SMS to your recipient with a link to reveal their gift."}
            </Text>

            <View style={styles.steps}>
              {(scheduledLabel
                ? [
                    { icon: "calendar-outline", text: `Held until ${scheduledLabel}` },
                    { icon: "phone-portrait-outline", text: "They get an SMS that morning" },
                    { icon: "gift-outline", text: "They open the link to reveal their gift" },
                    { icon: "qr-code-outline", text: "They show the QR code at the restaurant" },
                  ]
                : [
                    { icon: "phone-portrait-outline", text: "They get an SMS notification" },
                    { icon: "gift-outline", text: "They open the link to reveal their gift" },
                    { icon: "qr-code-outline", text: "They show the QR code at the restaurant" },
                    { icon: "checkmark-circle-outline", text: "Staff validates and they enjoy the meal" },
                  ]
              ).map((step, i) => (
                <View key={i} style={styles.step}>
                  <View style={styles.stepIcon}>
                    <Ionicons name={step.icon as any} size={18} color={Colors.primary} />
                  </View>
                  <Text style={styles.stepText}>{step.text}</Text>
                </View>
              ))}
            </View>
          </Animated.View>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => router.replace("/(tabs)/gifts")}
          >
            <Text style={styles.primaryBtnText}>View My Gifts</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => router.replace("/(tabs)")}
          >
            <Text style={styles.secondaryBtnText}>Back to Home</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
  },
  content: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 32,
    paddingVertical: 16,
  },
  successIcon: { alignItems: "center" },
  successIconOuter: {
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: Colors.success + "18",
    alignItems: "center",
    justifyContent: "center",
  },
  successIconInner: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: Colors.success,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: Colors.success,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 24,
    elevation: 12,
  },
  title: {
    fontSize: 36,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 12,
    textAlign: "center",
  },
  subtitle: {
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    textAlign: "center",
    lineHeight: 24,
    maxWidth: 320,
    marginBottom: 8,
  },
  steps: { gap: 12, width: "100%" },
  step: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  stepIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.primary + "15",
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
    flex: 1,
  },
  actions: { gap: 12 },
  primaryBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: "center",
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  primaryBtnText: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
  secondaryBtn: {
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: Colors.light.border,
  },
  secondaryBtnText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
  },
});
