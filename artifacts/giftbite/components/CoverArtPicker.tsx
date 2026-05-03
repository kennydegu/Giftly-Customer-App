import React from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Colors } from "@/constants/colors";
import { COVER_ART_THEMES } from "@/lib/coverArtThemes";
import { CoverArtCard } from "@/components/CoverArtCard";

interface Props {
  selectedThemeId: string;
  onSelect: (themeId: string) => void;
  recipientName?: string | null;
  occasion?: string | null;
}

export function CoverArtPicker({ selectedThemeId, onSelect, recipientName, occasion }: Props) {
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {COVER_ART_THEMES.map((theme) => {
          const selected = theme.id === selectedThemeId;
          return (
            <TouchableOpacity
              key={theme.id}
              activeOpacity={0.85}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onSelect(theme.id);
              }}
              style={[styles.tile, selected && { borderColor: theme.accent, borderWidth: 2.5 }]}
            >
              <CoverArtCard
                theme={theme}
                width={120}
                height={150}
                showLabel
                recipientName={recipientName}
                occasion={occasion}
              />
              <View style={styles.tileLabel}>
                <Text style={styles.tileName} numberOfLines={1}>
                  {theme.name}
                </Text>
                {selected && (
                  <Ionicons name="checkmark-circle" size={14} color={theme.accent} />
                )}
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { gap: 12, paddingHorizontal: 4, paddingVertical: 4 },
  tile: {
    borderRadius: 20,
    padding: 4,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: "#fff",
  },
  tileLabel: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingTop: 6,
    paddingBottom: 2,
  },
  tileName: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
    maxWidth: 110,
  },
});
