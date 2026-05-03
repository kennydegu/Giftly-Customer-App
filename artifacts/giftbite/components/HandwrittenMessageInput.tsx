import React from "react";
import { View, Text, StyleSheet, TextInput } from "react-native";
import { Colors } from "@/constants/colors";
import type { CoverArtTheme } from "@/lib/coverArtThemes";

interface Props {
  value: string;
  onChangeText: (t: string) => void;
  theme: CoverArtTheme;
  placeholder?: string;
  maxLength?: number;
  recipientName?: string | null;
  senderName?: string | null;
  editable?: boolean;
}

/**
 * Notecard-styled message input. Uses the Caveat handwriting font and tints
 * its paper/border to match the chosen cover-art theme so the wrap and the
 * note read as one piece. When `editable` is false (reveal screen), it
 * renders the message as static text and adds a sender signature line.
 */
export function HandwrittenMessageInput({
  value,
  onChangeText,
  theme,
  placeholder = "Write something heartfelt…",
  maxLength = 280,
  recipientName,
  senderName,
  editable = true,
}: Props) {
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.paper,
          borderColor: theme.accent + "55",
        },
      ]}
    >
      {recipientName ? (
        <Text style={[styles.salutation, { color: theme.ink }]}>
          Dear {recipientName},
        </Text>
      ) : null}

      {editable ? (
        <TextInput
          style={[
            styles.input,
            {
              color: theme.ink,
              minHeight: 120,
            },
          ]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={theme.ink + "66"}
          multiline
          maxLength={maxLength}
          textAlignVertical="top"
        />
      ) : (
        <Text style={[styles.input, { color: theme.ink }]}>
          {value || placeholder}
        </Text>
      )}

      {!editable && senderName ? (
        <Text style={[styles.signature, { color: theme.ink }]}>— {senderName}</Text>
      ) : null}

      {editable && (
        <Text style={styles.charCount}>
          {value.length}/{maxLength}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1.5,
    paddingHorizontal: 18,
    paddingVertical: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  salutation: {
    fontFamily: "Caveat_700Bold",
    fontSize: 24,
    marginBottom: 6,
  },
  input: {
    fontFamily: "Caveat_400Regular",
    fontSize: 24,
    lineHeight: 32,
  },
  signature: {
    fontFamily: "Caveat_700Bold",
    fontSize: 24,
    textAlign: "right",
    marginTop: 12,
  },
  charCount: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    textAlign: "right",
    marginTop: 8,
  },
});
