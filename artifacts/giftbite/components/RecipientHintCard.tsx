import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import type { PublicProfile } from "@/context/AppContext";

interface Props {
  profile: PublicProfile | null | undefined;
  recipientName?: string | null;
}

function formatList(parts: string[]): string {
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

function humanize(s: string): string {
  return s.replace(/_/g, " ").trim();
}

export function buildHintSentence(
  profile: PublicProfile,
  recipientName?: string | null,
): string | null {
  if (!profile.exists) return null;
  if (profile.sharingEnabled === false) return null;

  const allergies = (profile.allergies || []).map(humanize).filter(Boolean);
  const diets = (profile.dietaryPreferences || []).map(humanize).filter(Boolean);

  const cuisineCounts = new Map<string, number>();
  for (const r of profile.favoriteRestaurants || []) {
    const c = r.cuisineType?.trim();
    if (!c) continue;
    cuisineCounts.set(c, (cuisineCounts.get(c) || 0) + 1);
  }
  const topCuisines = Array.from(cuisineCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([c]) => c);

  const phrases: string[] = [];
  if (diets.length > 0) phrases.push(formatList(diets));
  if (allergies.length > 0) {
    phrases.push(`allergic to ${formatList(allergies)}`);
  }
  if (topCuisines.length > 0) {
    phrases.push(`loves ${formatList(topCuisines)}`);
  }

  if (phrases.length === 0) return null;

  const subject = recipientName?.trim() || profile.name?.trim() || "They";
  return `${subject} shares: ${phrases.join(", ")}`;
}

export function RecipientHintCard({ profile, recipientName }: Props) {
  if (!profile) return null;
  const sentence = buildHintSentence(profile, recipientName);
  if (!sentence) return null;
  const hasAllergies = (profile.allergies || []).length > 0;

  return (
    <View style={[styles.card, hasAllergies && styles.cardWarn]}>
      <Ionicons
        name={hasAllergies ? "warning" : "sparkles"}
        size={16}
        color={hasAllergies ? Colors.error : Colors.primary}
        style={styles.icon}
      />
      <Text style={styles.text} numberOfLines={2}>{sentence}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  cardWarn: {
    borderColor: Colors.error + "55",
    backgroundColor: Colors.error + "0D",
  },
  icon: {
    marginTop: 1,
  },
  text: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
    lineHeight: 18,
  },
});
