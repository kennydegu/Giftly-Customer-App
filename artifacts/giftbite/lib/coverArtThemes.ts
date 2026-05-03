export interface CoverArtTheme {
  id: string;
  name: string;
  emoji: string;
  gradient: [string, string];
  accent: string;
  ink: string;
  paper: string;
  description: string;
}

export const COVER_ART_THEMES: CoverArtTheme[] = [
  {
    id: "birthday",
    name: "Birthday Balloons",
    emoji: "🎈",
    gradient: ["#FFB199", "#FF6B9D"],
    accent: "#D6336C",
    ink: "#5A1F3A",
    paper: "#FFF5F8",
    description: "Festive & celebratory",
  },
  {
    id: "anniversary",
    name: "Anniversary Roses",
    emoji: "🌹",
    gradient: ["#C92A4B", "#7A1428"],
    accent: "#9B1D34",
    ink: "#3A0A14",
    paper: "#FFF1F2",
    description: "Romantic & elegant",
  },
  {
    id: "justBecause",
    name: "Just Because",
    emoji: "💛",
    gradient: ["#FFD86B", "#FF9A3C"],
    accent: "#E07A1F",
    ink: "#5A3300",
    paper: "#FFFAEC",
    description: "Sunny & warm",
  },
  {
    id: "holiday",
    name: "Holiday Wishes",
    emoji: "❄️",
    gradient: ["#1F6FEB", "#0B2A6B"],
    accent: "#0A4FCC",
    ink: "#0B1F4A",
    paper: "#F0F5FF",
    description: "Cool & festive",
  },
  {
    id: "congrats",
    name: "Congrats Confetti",
    emoji: "🎉",
    gradient: ["#A855F7", "#6D28D9"],
    accent: "#7C3AED",
    ink: "#3B0F66",
    paper: "#F8F3FF",
    description: "Bold & joyful",
  },
  {
    id: "thankYou",
    name: "Thank You Bloom",
    emoji: "💐",
    gradient: ["#22C55E", "#0E7C3A"],
    accent: "#16A34A",
    ink: "#0F3B1F",
    paper: "#F0FDF4",
    description: "Fresh & sincere",
  },
  {
    id: "getWell",
    name: "Get Well Soon",
    emoji: "🌷",
    gradient: ["#7DD3FC", "#0284C7"],
    accent: "#0EA5E9",
    ink: "#0B3A5C",
    paper: "#F0F9FF",
    description: "Calm & caring",
  },
  {
    id: "graduation",
    name: "Graduation Stars",
    emoji: "🎓",
    gradient: ["#1F2937", "#0F172A"],
    accent: "#F59E0B",
    ink: "#0F172A",
    paper: "#FAFAF9",
    description: "Sharp & proud",
  },
];

export const DEFAULT_COVER_ART_THEME_ID = "justBecause";

export function getCoverArtTheme(id?: string | null): CoverArtTheme {
  if (!id) return COVER_ART_THEMES.find((t) => t.id === DEFAULT_COVER_ART_THEME_ID)!;
  return (
    COVER_ART_THEMES.find((t) => t.id === id) ||
    COVER_ART_THEMES.find((t) => t.id === DEFAULT_COVER_ART_THEME_ID)!
  );
}

export function themeIdForOccasion(occasion?: string | null): string {
  switch ((occasion || "").toLowerCase()) {
    case "birthday":
      return "birthday";
    case "anniversary":
      return "anniversary";
    case "congrats":
    case "graduation":
      return occasion?.toLowerCase() === "graduation" ? "graduation" : "congrats";
    case "thank you":
      return "thankYou";
    case "get well":
      return "getWell";
    case "holiday":
      return "holiday";
    default:
      return DEFAULT_COVER_ART_THEME_ID;
  }
}
