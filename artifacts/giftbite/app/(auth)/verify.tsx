import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  ScrollView,
  InputAccessoryView,
  Keyboard,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

export default function VerifyScreen() {
  const insets = useSafeAreaInsets();
  const { phone, devOtp } = useLocalSearchParams<{ phone: string; devOtp: string }>();
  const { login, sendOtp } = useApp();
  const [code, setCode] = useState(devOtp || "");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [resent, setResent] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const autoSubmittedRef = useRef(false);
  const codeAccessoryId = "verify-code-accessory";

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 400);
  }, []);

  const submittingRef = useRef(false);
  const handleVerify = async (overrideCode?: string) => {
    const codeToVerify = overrideCode ?? code;
    if (codeToVerify.length !== 6) {
      setError("Please enter the 6-digit code");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    // Handler-level lock: protects every entry point (auto-submit, Verify
    // button tap, return-key onSubmitEditing) from firing a second login
    // request before the first one finishes.
    if (submittingRef.current) return;
    submittingRef.current = true;

    Keyboard.dismiss();
    setLoading(true);
    setError("");
    try {
      await login(phone, codeToVerify, name || undefined);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace("/(tabs)");
    } catch (e: any) {
      setError(e.message || "Invalid code. Please try again.");
      autoSubmittedRef.current = false;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  };

  const handleResend = async () => {
    try {
      await sendOtp(phone);
      setResent(true);
      setTimeout(() => setResent(false), 3000);
    } catch (e) {}
  };

  const displayPhone = phone.replace("+1", "").replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3");

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + (Platform.OS === "web" ? 67 : 24),
            paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 40),
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
        >
          <Ionicons name="arrow-back" size={24} color={Colors.light.text} />
        </TouchableOpacity>

        <View style={styles.header}>
          <View style={[styles.iconBg]}>
            <Ionicons name="phone-portrait-outline" size={36} color={Colors.primary} />
          </View>
          <Text style={styles.title}>Check your texts</Text>
          <Text style={styles.subtitle}>
            We sent a 6-digit code to{"\n"}
            <Text style={styles.phoneText}>{displayPhone}</Text>
          </Text>
        </View>

        <View style={styles.form}>
          <Text style={styles.inputLabel}>Verification code</Text>
          <TextInput
            ref={inputRef}
            style={[styles.codeInput, error ? styles.codeInputError : null]}
            value={code}
            onChangeText={(t) => {
              setError("");
              const next = t.replace(/\D/g, "").slice(0, 6);
              setCode(next);
              // Auto-submit the moment the user types the 6th digit so the
              // number pad never blocks the Verify button. The flag prevents
              // a second submit while the request is already in flight.
              if (next.length === 6 && !autoSubmittedRef.current && !loading) {
                autoSubmittedRef.current = true;
                handleVerify(next);
              } else if (next.length < 6) {
                autoSubmittedRef.current = false;
              }
            }}
            placeholder="000000"
            placeholderTextColor={Colors.light.textMuted}
            keyboardType="number-pad"
            maxLength={6}
            textAlign="center"
            inputAccessoryViewID={Platform.OS === "ios" ? codeAccessoryId : undefined}
            returnKeyType="done"
            onSubmitEditing={() => handleVerify()}
          />

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <Text style={styles.nameLabel}>Your name (optional)</Text>
          <TextInput
            style={styles.nameInput}
            value={name}
            onChangeText={setName}
            placeholder="First name"
            placeholderTextColor={Colors.light.textMuted}
            autoCapitalize="words"
          />

          <TouchableOpacity
            style={[styles.btn, (loading || code.length !== 6) && styles.btnDisabled]}
            onPress={() => handleVerify()}
            disabled={loading || code.length !== 6}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={styles.btnText}>Verify & Continue</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity onPress={handleResend} style={styles.resendBtn}>
            <Text style={styles.resendText}>
              {resent ? "Code resent!" : "Didn't get a code? Resend"}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {Platform.OS === "ios" && (
        <InputAccessoryView nativeID={codeAccessoryId}>
          <View style={styles.accessoryBar}>
            <TouchableOpacity
              onPress={() => Keyboard.dismiss()}
              style={styles.accessoryDone}
              activeOpacity={0.7}
            >
              <Text style={styles.accessoryDoneText}>Done</Text>
            </TouchableOpacity>
          </View>
        </InputAccessoryView>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  content: { flexGrow: 1, paddingHorizontal: 24 },
  backBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -8,
    marginBottom: 32,
  },
  header: { alignItems: "center", marginBottom: 48 },
  iconBg: {
    width: 88,
    height: 88,
    borderRadius: 24,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 24,
  },
  title: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    textAlign: "center",
    lineHeight: 24,
  },
  phoneText: {
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  form: { flex: 1 },
  inputLabel: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
    marginBottom: 10,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  codeInput: {
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    height: 72,
    fontSize: 32,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 8,
    letterSpacing: 12,
  },
  codeInputError: { borderColor: Colors.error },
  errorText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.error,
    marginBottom: 16,
  },
  nameLabel: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
    marginBottom: 10,
    marginTop: 20,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  nameInput: {
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    height: 56,
    fontSize: 17,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
    paddingHorizontal: 20,
    marginBottom: 24,
  },
  btn: {
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 8,
  },
  btnDisabled: { opacity: 0.5 },
  btnText: {
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  resendBtn: { alignItems: "center", padding: 16, marginTop: 8 },
  resendText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.primary,
  },
  accessoryBar: {
    flexDirection: "row",
    justifyContent: "flex-end",
    backgroundColor: "#F1F1F4",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#C7C7CC",
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  accessoryDone: {
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  accessoryDoneText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
});
