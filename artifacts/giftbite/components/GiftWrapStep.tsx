import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Colors } from "@/constants/colors";
import { CoverArtPicker } from "@/components/CoverArtPicker";
import { HandwrittenMessageInput } from "@/components/HandwrittenMessageInput";
import { VoiceMemoRecorder, type RecordedMemo } from "@/components/VoiceMemoRecorder";
import { getCoverArtTheme } from "@/lib/coverArtThemes";

interface Props {
  themeId: string;
  onThemeChange: (id: string) => void;
  message: string;
  onMessageChange: (m: string) => void;
  voiceMemo: RecordedMemo | null;
  onVoiceMemoChange: (m: RecordedMemo | null) => void;
  recipientName?: string | null;
  occasion?: string | null;
}

/**
 * Composite "Wrap your gift" step used by both the menu gift-builder and the
 * cover-a-tab flow. Picks the cover-art theme, captures the handwritten note,
 * and (optionally) records a ≤30s voice memo. The selected theme tints the
 * note paper + voice-memo controls so the wrap reads as a single piece.
 */
export function GiftWrapStep({
  themeId,
  onThemeChange,
  message,
  onMessageChange,
  voiceMemo,
  onVoiceMemoChange,
  recipientName,
  occasion,
}: Props) {
  const theme = getCoverArtTheme(themeId);
  return (
    <View style={styles.wrap}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>Wrap your gift</Text>
        <Text style={styles.subtitle}>Pick a cover, write a note, add your voice</Text>
      </View>

      <Text style={styles.subhead}>Cover art</Text>
      <CoverArtPicker
        selectedThemeId={themeId}
        onSelect={onThemeChange}
        recipientName={recipientName}
        occasion={occasion}
      />

      <Text style={[styles.subhead, { marginTop: 18 }]}>Handwritten note</Text>
      <HandwrittenMessageInput
        value={message}
        onChangeText={onMessageChange}
        theme={theme}
        recipientName={recipientName}
      />

      <Text style={[styles.subhead, { marginTop: 18 }]}>Voice memo (optional)</Text>
      <VoiceMemoRecorder memo={voiceMemo} onChange={onVoiceMemoChange} tint={theme.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  titleRow: { marginBottom: 8 },
  title: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  subhead: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 8,
  },
});
