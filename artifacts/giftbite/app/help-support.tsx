import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Platform,
  Linking,
  Alert,
  TextInput,
  ActivityIndicator,
  LayoutAnimation,
  UIManager,
} from "react-native";
import { router, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const SUPPORT_EMAIL = "support@giftly.app";
const SUPPORT_PHONE = "+18005554438";
const HELP_CENTER_URL = "https://giftly.app/help";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type ContactOption = {
  key: string;
  icon: IoniconName;
  label: string;
  subtitle: string;
  onPress: () => void;
};

type Faq = {
  q: string;
  a: string;
};

const FAQS: Faq[] = [
  {
    q: "How do I send a gift?",
    a: "Tap the gift button on the home tab, choose a restaurant or item, pick a recipient from your contacts, add a personal message, and check out. We'll text the recipient a link to redeem.",
  },
  {
    q: "What happens if my recipient doesn't redeem the gift?",
    a: "Recipients have 90 days to redeem. If a gift goes unredeemed, the full amount is refunded to your original payment method automatically.",
  },
  {
    q: "Can I change or cancel a gift after sending?",
    a: "You can cancel any gift that hasn't been redeemed yet. Open the gift from your history and tap Cancel — the refund usually arrives within 3-5 business days.",
  },
  {
    q: "How do I update my payment method?",
    a: "Go to Profile → Payment Methods. You can add a new card, set a default, or remove cards you no longer use.",
  },
  {
    q: "Is my information private?",
    a: "Yes. You control what gift-givers can see in Profile → Privacy & Sharing. We never sell your data.",
  },
  {
    q: "How do refunds work?",
    a: "Refunds for cancelled or unredeemed gifts go back to your original payment method. Contact support if you don't see a refund within 7 business days.",
  },
];

function ContactRow({
  icon,
  label,
  subtitle,
  onPress,
  isLast,
}: {
  icon: IoniconName;
  label: string;
  subtitle: string;
  onPress: () => void;
  isLast: boolean;
}) {
  return (
    <View>
      <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.7}>
        <View style={styles.rowIconBg}>
          <Ionicons name={icon} size={20} color={Colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.rowLabel}>{label}</Text>
          <Text style={styles.rowSubtitle}>{subtitle}</Text>
        </View>
        <Ionicons
          name="chevron-forward"
          size={18}
          color={Colors.light.border}
        />
      </TouchableOpacity>
      {!isLast && <View style={styles.divider} />}
    </View>
  );
}

function FaqRow({
  faq,
  expanded,
  onToggle,
  isLast,
}: {
  faq: Faq;
  expanded: boolean;
  onToggle: () => void;
  isLast: boolean;
}) {
  return (
    <View>
      <TouchableOpacity
        style={styles.faqHeader}
        onPress={onToggle}
        activeOpacity={0.7}
      >
        <Text style={styles.faqQuestion}>{faq.q}</Text>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={18}
          color={Colors.light.textMuted}
        />
      </TouchableOpacity>
      {expanded && <Text style={styles.faqAnswer}>{faq.a}</Text>}
      {!isLast && <View style={styles.divider} />}
    </View>
  );
}

export default function HelpSupportScreen() {
  const insets = useSafeAreaInsets();
  const { user, apiPost } = useApp();
  const topPad = insets.top + (Platform.OS === "web" ? 67 : 12);

  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [reportText, setReportText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const toggleFaq = (idx: number) => {
    Haptics.selectionAsync();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpenFaq((prev) => (prev === idx ? null : idx));
  };

  const tryOpen = async (url: string, fallbackMessage: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        Alert.alert("Unable to open", fallbackMessage);
        return;
      }
      await Linking.openURL(url);
    } catch {
      Alert.alert("Unable to open", fallbackMessage);
    }
  };

  const contactOptions: ContactOption[] = [
    {
      key: "email",
      icon: "mail-outline",
      label: "Email support",
      subtitle: SUPPORT_EMAIL,
      onPress: () => {
        Haptics.selectionAsync();
        const subject = encodeURIComponent("Giftly support request");
        const body = encodeURIComponent(
          `\n\n---\nUser: ${user?.name || "Guest"}${user?.email ? ` (${user.email})` : ""}`,
        );
        tryOpen(
          `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`,
          `Email us at ${SUPPORT_EMAIL}`,
        );
      },
    },
    {
      key: "phone",
      icon: "call-outline",
      label: "Call support",
      subtitle: "Mon–Fri, 9am–6pm PT",
      onPress: () => {
        Haptics.selectionAsync();
        tryOpen(`tel:${SUPPORT_PHONE}`, `Call us at ${SUPPORT_PHONE}`);
      },
    },
    {
      key: "help-center",
      icon: "globe-outline",
      label: "Visit Help Center",
      subtitle: "Guides, tips, and tutorials",
      onPress: () => {
        Haptics.selectionAsync();
        tryOpen(HELP_CENTER_URL, `Visit ${HELP_CENTER_URL}`);
      },
    },
  ];

  const handleSubmitReport = async () => {
    const trimmed = reportText.trim();
    if (trimmed.length < 10) {
      Alert.alert(
        "A little more detail, please",
        "Tell us what happened in at least a sentence or two so we can help.",
      );
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSubmitting(true);
    try {
      await apiPost("/support/reports", {
        message: trimmed,
        userId: user?.id ?? null,
        platform: Platform.OS,
      });
      setReportText("");
      Alert.alert(
        "Report sent",
        "Thanks — our team will review it and reach out if we need more info.",
      );
    } catch {
      Alert.alert(
        "We couldn't send that",
        `Please email us at ${SUPPORT_EMAIL} and we'll take a look right away.`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topPad }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={26} color={Colors.light.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Help & Support</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: insets.bottom + (Platform.OS === "web" ? 40 : 24),
        }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.intro}>
          We're here to help. Reach out any way you'd like, browse common
          questions, or send us a note about something that's not working.
        </Text>

        <View style={{ marginTop: 22 }}>
          <Text style={styles.sectionLabel}>Contact us</Text>
          <Text style={styles.sectionDescription}>
            Average response time is under 4 hours during business hours.
          </Text>
          <View style={styles.card}>
            {contactOptions.map((opt, idx) => (
              <ContactRow
                key={opt.key}
                icon={opt.icon}
                label={opt.label}
                subtitle={opt.subtitle}
                onPress={opt.onPress}
                isLast={idx === contactOptions.length - 1}
              />
            ))}
          </View>
        </View>

        <View style={{ marginTop: 22 }}>
          <Text style={styles.sectionLabel}>Frequently asked</Text>
          <Text style={styles.sectionDescription}>
            Quick answers to the things people ask most.
          </Text>
          <View style={styles.card}>
            {FAQS.map((faq, idx) => (
              <FaqRow
                key={faq.q}
                faq={faq}
                expanded={openFaq === idx}
                onToggle={() => toggleFaq(idx)}
                isLast={idx === FAQS.length - 1}
              />
            ))}
          </View>
        </View>

        <View style={{ marginTop: 22 }}>
          <Text style={styles.sectionLabel}>Report a problem</Text>
          <Text style={styles.sectionDescription}>
            Found a bug or something looks off? Tell us what happened.
          </Text>
          <View style={styles.card}>
            <View style={styles.reportInner}>
              <TextInput
                style={styles.reportInput}
                value={reportText}
                onChangeText={setReportText}
                placeholder="Describe what happened, what you expected, and any steps to reproduce…"
                placeholderTextColor={Colors.light.textMuted}
                multiline
                maxLength={2000}
                editable={!submitting}
              />
              <View style={styles.reportFooter}>
                <Text style={styles.charCount}>
                  {reportText.length}/2000
                </Text>
                <TouchableOpacity
                  style={[
                    styles.submitBtn,
                    (submitting || reportText.trim().length === 0) &&
                      styles.submitBtnDisabled,
                  ]}
                  onPress={handleSubmitReport}
                  disabled={submitting || reportText.trim().length === 0}
                  activeOpacity={0.8}
                >
                  {submitting ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text style={styles.submitBtnText}>Send report</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>

        <Text style={styles.footer}>
          For urgent issues with an in-progress order, calling support is the
          fastest way to get help.
        </Text>
      </ScrollView>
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
    backgroundColor: Colors.primary + "15",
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
  faqHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  faqQuestion: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  faqAnswer: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    lineHeight: 19,
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  reportInner: {
    padding: 14,
    gap: 12,
  },
  reportInput: {
    minHeight: 110,
    maxHeight: 220,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.text,
    backgroundColor: Colors.light.surface,
    textAlignVertical: "top",
  },
  reportFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  charCount: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  submitBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 12,
    minWidth: 120,
    alignItems: "center",
    justifyContent: "center",
  },
  submitBtnDisabled: {
    opacity: 0.5,
  },
  submitBtnText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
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
