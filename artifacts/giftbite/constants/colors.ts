const primary = "#E8442A"; // Warm coral red
const primaryLight = "#FF6B52";
const primaryDark = "#C4321A";

const accent = "#F5A623"; // Golden amber
const accentLight = "#FFD06B";

const success = "#27AE60";
const error = "#E74C3C";
const warning = "#F39C12";

const dark = "#1A0A05";
const darkCard = "#2A1410";
const textPrimary = "#1A0A05";
const textSecondary = "#6B4C44";
const textMuted = "#A07868";

const lightBg = "#FFF9F7";
const lightCard = "#FFFFFF";
const lightBorder = "#F0E0D8";
const lightSurface = "#FFF2EE";

export const Colors = {
  primary,
  primaryLight,
  primaryDark,
  accent,
  accentLight,
  success,
  error,
  warning,

  light: {
    text: textPrimary,
    textSecondary,
    textMuted,
    background: lightBg,
    card: lightCard,
    border: lightBorder,
    surface: lightSurface,
    tint: primary,
    tabIconDefault: textMuted,
    tabIconSelected: primary,
  },

  dark: {
    text: "#FFF9F7",
    textSecondary: "#D4B5AD",
    textMuted: "#8A6055",
    background: dark,
    card: darkCard,
    border: "#3D1C14",
    surface: "#331510",
    tint: primaryLight,
    tabIconDefault: "#6B4040",
    tabIconSelected: primaryLight,
  },
};

export default Colors;
