import React from "react";
import { View, Text, StyleSheet, ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Stop, Rect, Circle, Path } from "react-native-svg";
import type { CoverArtTheme } from "@/lib/coverArtThemes";

interface Props {
  theme: CoverArtTheme;
  width: number;
  height: number;
  showLabel?: boolean;
  recipientName?: string | null;
  occasion?: string | null;
  style?: ViewStyle;
}

export function CoverArtCard({
  theme,
  width,
  height,
  showLabel,
  recipientName,
  occasion,
  style,
}: Props) {
  const gradId = `g_${theme.id}`;
  return (
    <View style={[{ width, height, borderRadius: 18, overflow: "hidden" }, style]}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={theme.gradient[0]} stopOpacity="1" />
            <Stop offset="1" stopColor={theme.gradient[1]} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width={width} height={height} fill={`url(#${gradId})`} />
        {/* Subtle decorative shapes that read like envelope ornamentation */}
        <Circle cx={width * 0.85} cy={height * 0.18} r={width * 0.18} fill="#fff" opacity={0.12} />
        <Circle cx={width * 0.12} cy={height * 0.85} r={width * 0.22} fill="#fff" opacity={0.08} />
        {/* Envelope flap line */}
        <Path
          d={`M0 ${height * 0.35} L${width / 2} ${height * 0.6} L${width} ${height * 0.35}`}
          stroke="#ffffff"
          strokeOpacity={0.35}
          strokeWidth={1.5}
          fill="none"
        />
      </Svg>
      <View style={styles.overlay} pointerEvents="none">
        <Text style={styles.emoji}>{theme.emoji}</Text>
        {showLabel && (
          <>
            {occasion && <Text style={styles.occasion}>{occasion}</Text>}
            {recipientName ? (
              <Text style={styles.recipient} numberOfLines={1}>
                For {recipientName}
              </Text>
            ) : (
              <Text style={styles.recipient}>{theme.name}</Text>
            )}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  emoji: { fontSize: 38 },
  occasion: {
    marginTop: 4,
    fontSize: 11,
    color: "#fff",
    opacity: 0.85,
    fontFamily: "Inter_600SemiBold",
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  recipient: {
    marginTop: 2,
    fontSize: 14,
    color: "#fff",
    fontFamily: "Caveat_700Bold",
    textShadowColor: "rgba(0,0,0,0.25)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
});
