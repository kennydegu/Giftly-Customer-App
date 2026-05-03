import type { ComponentProps } from "react";
import { Ionicons } from "@expo/vector-icons";

type IoniconName = ComponentProps<typeof Ionicons>["name"];

export interface Occasion {
  slug: string;
  label: string;
  icon: IoniconName;
  color: string;
  blurb: string;
  itemsHeading: string;
  restaurantsHeading: string;
  emptyMessage: string;
}

export const OCCASIONS: Occasion[] = [
  {
    slug: "birthday",
    label: "Birthday",
    icon: "balloon-outline",
    color: "#FF6B52",
    blurb: "Sweet treats and birthday-worthy desserts",
    itemsHeading: "Birthday treats",
    restaurantsHeading: "Top spots for birthday gifts",
    emptyMessage: "No birthday picks nearby right now",
  },
  {
    slug: "anniversary",
    label: "Anniversary",
    icon: "heart-outline",
    color: "#E91E63",
    blurb: "Champagne, wine, and elegant favorites",
    itemsHeading: "Romantic picks",
    restaurantsHeading: "Top-rated spots for anniversaries",
    emptyMessage: "No champagne picks nearby right now",
  },
  {
    slug: "congrats",
    label: "Congrats",
    icon: "star-outline",
    color: "#F5A623",
    blurb: "Premium plates worth celebrating",
    itemsHeading: "Celebratory dishes",
    restaurantsHeading: "Top spots to celebrate",
    emptyMessage: "No celebratory picks nearby right now",
  },
  {
    slug: "thank-you",
    label: "Thank You",
    icon: "flower-outline",
    color: "#4CAF50",
    blurb: "Coffee, tea, and thoughtful little treats",
    itemsHeading: "Thoughtful treats",
    restaurantsHeading: "Cozy spots to say thanks",
    emptyMessage: "No thank-you picks nearby right now",
  },
  {
    slug: "just-because",
    label: "Just Because",
    icon: "sparkles-outline",
    color: "#9C27B0",
    blurb: "Popular picks loved by everyone",
    itemsHeading: "Popular right now",
    restaurantsHeading: "Crowd favorites",
    emptyMessage: "No popular picks nearby right now",
  },
];

export function getOccasion(slug: string | undefined | null): Occasion | undefined {
  if (!slug) return undefined;
  return OCCASIONS.find((o) => o.slug === slug);
}
