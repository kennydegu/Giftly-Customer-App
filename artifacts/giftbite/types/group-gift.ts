export type GroupGiftStatus =
  | "open"
  | "funded"
  | "sent"
  | "cancelled"
  | "expired";

export interface GroupGiftItem {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  photo: string | null;
}

export interface GroupGiftContributorEntry {
  id: string;
  name: string | null;
  amount: number;
  createdAt: string;
}

// Returned by GET /group-gifts and GET /group-gifts/:id (authorized).
// Includes recipient PII because the caller is the organizer or a
// confirmed contributor.
export interface GroupGiftDetail {
  id: string;
  organizerId: string;
  organizer: { id: string; name: string | null } | null;
  restaurantId: string;
  restaurantName: string;
  restaurantAddress: string;
  items: GroupGiftItem[];
  recipientPhone: string;
  recipientName: string | null;
  message: string | null;
  occasion: string | null;
  targetAmount: number;
  collectedAmount: number;
  status: GroupGiftStatus;
  shareCode: string;
  giftId: string | null;
  expirationDate?: string;
  createdAt: string;
  contributors: GroupGiftContributorEntry[];
  contributorCount: number;
}

// Item shape in GET /group-gifts (the wallet listing).
export interface GroupGiftListItem extends GroupGiftDetail {
  role: "organizer" | "contributor";
  myContribution: number;
}

// Returned by GET /group-gifts/share/:shareCode. Public — does NOT
// include recipientPhone or contributor identities.
export interface GroupGiftPublic {
  id: string;
  organizer: { name: string | null } | null;
  restaurantName: string;
  items: GroupGiftItem[];
  recipientName: string | null;
  message: string | null;
  occasion: string | null;
  targetAmount: number;
  collectedAmount: number;
  status: GroupGiftStatus;
  shareCode: string;
  contributorCount: number;
  contributorFirstNames: string[];
}
