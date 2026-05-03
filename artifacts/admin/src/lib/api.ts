export const API_BASE = "/api/admin";

export async function fetchApi<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("giftly_admin_token");
  const headers = new Headers(options.headers);
  
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  
  if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  
  if (res.status === 401) {
    localStorage.removeItem("giftly_admin_token");
    window.location.href = "/admin/login";
    throw new Error("Unauthorized");
  }
  
  if (!res.ok) {
    let message = "An error occurred";
    try {
      const err = await res.json();
      message = err.error || err.message || message;
    } catch {
      message = `HTTP Error ${res.status}`;
    }
    throw new Error(message);
  }
  
  return res.json() as Promise<T>;
}

// Group gift admin types — mirror the API shape from
// GET /admin/group-gifts (artifacts/api-server/src/routes/admin.ts).
export interface GroupGiftContribution {
  id: string;
  contributorId: string;
  contributorName: string | null;
  amount: number;
  createdAt: string;
}
export interface GroupGift {
  id: string;
  organizerId: string;
  organizerName: string | null;
  organizerPhone: string | null;
  restaurantId: string;
  restaurantName: string;
  recipientPhone: string;
  recipientName: string | null;
  targetAmount: number;
  collectedAmount: number;
  contributorCount: number;
  status: "open" | "funded" | "cancelled" | "sent" | "expired";
  shareCode: string;
  giftId: string | null;
  createdAt: string;
  contributions: GroupGiftContribution[];
}

// Data Types
export interface Stats {
  totalGifts: number;
  totalRevenue: number;
  totalUsers: number;
  totalRestaurants: number;
  pendingGifts: number;
  redeemedGifts: number;
  revenueThisMonth: number;
}

export interface Restaurant {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
  website: string;
  cuisineType: string;
  description: string;
  priceRange: string;
  hours: string;
  photos: string[];
  isFeatured: boolean;
  isActive: boolean;
  rating: number;
  reviewCount: number;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  price: number;
  category: string;
  photo: string;
  dietaryTags: string[];
  isPopular: boolean;
  isActive: boolean;
}

export interface User {
  id: string;
  name: string;
  phone: string;
  email: string;
  createdAt: string;
  isActive: boolean;
  giftsSent: number;
  giftsReceived: number;
}

export interface GiftItem {
  name: string;
  price: number;
  quantity: number;
}

export interface Gift {
  id: string;
  restaurantName: string;
  senderPhone: string;
  recipientPhone: string;
  items: GiftItem[];
  subtotal: number;
  feeAmount: number;
  totalAmount: number;
  status: "scheduled" | "pending" | "paid" | "redeemed" | "expired" | "refunded";
  occasion: string;
  message: string;
  createdAt: string;
  expiresAt: string;
  redeemedAt: string | null;
  scheduledFor?: string | null;
}
