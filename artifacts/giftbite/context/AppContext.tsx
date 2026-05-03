import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback, ReactNode } from "react";
import { Platform } from "react-native";
import { registerForPushNotificationsAsync } from "@/lib/push";

const API_BASE = process.env.EXPO_PUBLIC_DOMAIN
  ? `https://${process.env.EXPO_PUBLIC_DOMAIN}/api`
  : "/api";

export interface User {
  id: string;
  name?: string | null;
  phone: string;
  email?: string | null;
  profilePhoto?: string | null;
  giftBalance?: number;
  country?: string | null;
  city?: string | null;
  gender?: string | null;
  birthday?: string | null;
  dietaryPreferences?: string[];
  allergies?: string[];
  favoritesVisible?: boolean;
  shareLocation?: boolean;
  shareDietary?: boolean;
  shareAllergies?: boolean;
  shareFavorites?: boolean;
  shareBirthday?: boolean;
  shareGiftHistory?: boolean;
}

export interface GiftCartItem {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  photo?: string | null;
}

export type BrowseSortKey = "default" | "rating" | "priceAsc" | "priceDesc";

export interface BrowseFilters {
  cuisine: string;
  prices: string[];
  minRating: number | null;
  sortBy: BrowseSortKey;
}

export const DEFAULT_BROWSE_FILTERS: BrowseFilters = {
  cuisine: "All",
  prices: [],
  minRating: null,
  sortBy: "default",
};

export interface LastLocation {
  label: string;
  lat: number;
  lng: number;
}

export interface FavoriteRestaurant {
  id: string;
  name: string;
  cuisineType?: string | null;
  city?: string | null;
  photos?: string[] | null;
  priceRange?: string | null;
  rating?: number | null;
}

export interface FavoriteMenuItem {
  id: string;
  name: string;
  restaurantId: string;
  price: number;
  photo?: string | null;
  category?: string | null;
}

export interface FavoritesState {
  restaurantIds: string[];
  menuItemIds: string[];
  restaurants: FavoriteRestaurant[];
  menuItems: FavoriteMenuItem[];
}

export type CardBrand = "visa" | "mastercard" | "amex" | "discover" | "unknown";

export interface SavedCard {
  id: string;
  brand: CardBrand;
  last4: string;
  expiry: string; // MM/YY
  name: string;
  isDefault: boolean;
}

export function detectCardBrand(numberDigits: string): CardBrand {
  const n = numberDigits.replace(/\D/g, "");
  if (/^4/.test(n)) return "visa";
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(n)) return "mastercard";
  if (/^3[47]/.test(n)) return "amex";
  if (/^(6011|65|64[4-9]|622)/.test(n)) return "discover";
  return "unknown";
}

export interface PublicProfile {
  exists: boolean;
  sharingEnabled?: boolean;
  name?: string | null;
  city?: string | null;
  country?: string | null;
  dietaryPreferences?: string[];
  allergies?: string[];
  birthday?: string | null; // "MM-DD" when shared, otherwise null
  giftsReceived?: number | null;
  favoriteRestaurants?: Array<{ id: string; name: string; cuisineType?: string | null; city?: string | null; photos?: string[] | null; priceRange?: string | null }>;
  favoriteMenuItems?: Array<{ id: string; name: string; restaurantId: string; price: number; photo?: string | null; category?: string | null }>;
}

interface AppContextValue {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  cart: GiftCartItem[];
  cartRestaurantId: string | null;
  browseFilters: BrowseFilters;
  setBrowseFilters: (updater: BrowseFilters | ((prev: BrowseFilters) => BrowseFilters)) => void;
  resetBrowseFilters: () => void;
  lastLocation: LastLocation | null;
  setLastLocation: (loc: LastLocation | null) => void;
  favorites: FavoritesState;
  refreshFavorites: () => Promise<void>;
  toggleFavoriteRestaurant: (restaurantId: string) => Promise<void>;
  toggleFavoriteMenuItem: (menuItemId: string) => Promise<void>;
  isFavoriteRestaurant: (restaurantId: string) => boolean;
  isFavoriteMenuItem: (menuItemId: string) => boolean;
  fetchPublicProfile: (e164Phone: string) => Promise<PublicProfile>;
  savedCards: SavedCard[];
  addSavedCard: (input: { number: string; expiry: string; name: string; isDefault?: boolean }) => Promise<SavedCard>;
  deleteSavedCard: (id: string) => Promise<void>;
  setDefaultCard: (id: string) => Promise<void>;
  defaultCard: SavedCard | null;
  login: (phone: string, otp: string, name?: string) => Promise<void>;
  logout: () => Promise<void>;
  sendOtp: (phone: string) => Promise<{ otp?: string }>;
  addToCart: (item: GiftCartItem, restaurantId: string) => void;
  removeFromCart: (menuItemId: string) => void;
  updateCartQuantity: (menuItemId: string, quantity: number) => void;
  clearCart: () => void;
  updateUser: (updates: Partial<User>) => Promise<void>;
  apiGet: (path: string) => Promise<any>;
  apiPost: (path: string, body: any) => Promise<any>;
  apiPatch: (path: string, body: any) => Promise<any>;
  apiDelete: (path: string) => Promise<any>;
}

const BROWSE_FILTERS_KEY = "giftly_browse_filters";
const LAST_LOCATION_KEY = "giftly_last_location";
const SAVED_CARDS_KEY_PREFIX = "giftly_saved_cards_";
const LEGACY_SAVED_CARDS_KEY = "giftly_saved_cards";
const savedCardsKeyForUser = (userId: string) => `${SAVED_CARDS_KEY_PREFIX}${userId}`;

const AppContext = createContext<AppContextValue | null>(null);

const EMPTY_FAVORITES: FavoritesState = { restaurantIds: [], menuItemIds: [], restaurants: [], menuItems: [] };

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [cart, setCart] = useState<GiftCartItem[]>([]);
  const [cartRestaurantId, setCartRestaurantId] = useState<string | null>(null);
  const [browseFilters, setBrowseFiltersState] = useState<BrowseFilters>(DEFAULT_BROWSE_FILTERS);
  const [filtersHydrated, setFiltersHydrated] = useState(false);
  const [lastLocation, setLastLocationState] = useState<LastLocation | null>(null);
  const [favorites, setFavorites] = useState<FavoritesState>(EMPTY_FAVORITES);
  const [savedCards, setSavedCards] = useState<SavedCard[]>([]);
  const [cardsHydrated, setCardsHydrated] = useState(false);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;

  useEffect(() => {
    const restore = async () => {
      try {
        const [savedToken, savedUser, savedFilters] = await Promise.all([
          AsyncStorage.getItem("giftly_token"),
          AsyncStorage.getItem("giftly_user"),
          AsyncStorage.getItem(BROWSE_FILTERS_KEY),
          AsyncStorage.removeItem(LAST_LOCATION_KEY).catch(() => {}),
          // Drop legacy globally-keyed cards from any prior install
          AsyncStorage.removeItem(LEGACY_SAVED_CARDS_KEY).catch(() => {}),
        ]);
        if (savedToken && savedUser) {
          setToken(savedToken);
          setUser(JSON.parse(savedUser));
        }
        if (savedFilters) {
          try {
            const parsed = JSON.parse(savedFilters);
            setBrowseFiltersState({ ...DEFAULT_BROWSE_FILTERS, ...parsed });
          } catch {}
        }
      } catch {} finally {
        setFiltersHydrated(true);
        setIsLoading(false);
      }
    };
    restore();
  }, []);

  // Load saved cards scoped to the current user; reset on logout.
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) {
      setSavedCards([]);
      setCardsHydrated(false);
      return;
    }
    const userId = user.id;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(savedCardsKeyForUser(userId));
        if (cancelled) return;
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            setSavedCards(Array.isArray(parsed) ? parsed : []);
          } catch {
            setSavedCards([]);
          }
        } else {
          setSavedCards([]);
        }
      } finally {
        if (!cancelled) setCardsHydrated(true);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  useEffect(() => {
    if (!cardsHydrated || !user?.id) return;
    AsyncStorage.setItem(savedCardsKeyForUser(user.id), JSON.stringify(savedCards)).catch(() => {});
  }, [savedCards, cardsHydrated, user?.id]);

  useEffect(() => {
    if (!filtersHydrated) return;
    AsyncStorage.setItem(BROWSE_FILTERS_KEY, JSON.stringify(browseFilters)).catch(() => {});
  }, [browseFilters, filtersHydrated]);

  const pushRegisteredForUserRef = useRef<string | null>(null);
  useEffect(() => {
    if (Platform.OS === "web") return;
    if (!user || !token) {
      pushRegisteredForUserRef.current = null;
      return;
    }
    if (pushRegisteredForUserRef.current === user.id) return;
    pushRegisteredForUserRef.current = user.id;
    (async () => {
      try {
        const expoToken = await registerForPushNotificationsAsync();
        if (!expoToken) return;
        await fetch(`${API_BASE}/push-tokens`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ token: expoToken, platform: Platform.OS }),
        });
      } catch {}
    })();
  }, [user, token]);

  const setLastLocation = (loc: LastLocation | null) => {
    setLastLocationState(loc);
  };

  const setBrowseFilters = (updater: BrowseFilters | ((prev: BrowseFilters) => BrowseFilters)) => {
    setBrowseFiltersState((prev) =>
      typeof updater === "function" ? (updater as (p: BrowseFilters) => BrowseFilters)(prev) : updater
    );
  };
  const resetBrowseFilters = () => setBrowseFiltersState(DEFAULT_BROWSE_FILTERS);

  const apiGet = useCallback(async (path: string) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (tokenRef.current) headers["Authorization"] = `Bearer ${tokenRef.current}`;
    const res = await fetch(`${API_BASE}${path}`, { headers });
    if (!res.ok) throw new Error(`API error: ${res.status}`);
    return res.json();
  }, []);

  const apiPost = useCallback(async (path: string, body: any) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (tokenRef.current) headers["Authorization"] = `Bearer ${tokenRef.current}`;
    const res = await fetch(`${API_BASE}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `API error: ${res.status}`);
    }
    return res.json();
  }, []);

  const apiPatch = useCallback(async (path: string, body: any) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (tokenRef.current) headers["Authorization"] = `Bearer ${tokenRef.current}`;
    const res = await fetch(`${API_BASE}${path}`, { method: "PATCH", headers, body: JSON.stringify(body) });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `API error: ${res.status}`);
    }
    return res.json();
  }, []);

  const apiDelete = useCallback(async (path: string) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (tokenRef.current) headers["Authorization"] = `Bearer ${tokenRef.current}`;
    const res = await fetch(`${API_BASE}${path}`, { method: "DELETE", headers });
    if (!res.ok) throw new Error(`API error: ${res.status}`);
    return res.json();
  }, []);

  const sendOtp = async (phone: string) => {
    const res = await fetch(`${API_BASE}/auth/send-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone }),
    });
    return res.json();
  };

  const login = async (phone: string, otp: string, name?: string) => {
    const res = await fetch(`${API_BASE}/auth/verify-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, otp, name }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Authentication failed");
    }
    const data = await res.json();
    setToken(data.token);
    setUser(data.user);
    await AsyncStorage.setItem("giftly_token", data.token);
    await AsyncStorage.setItem("giftly_user", JSON.stringify(data.user));
  };

  const logout = async () => {
    setToken(null);
    setUser(null);
    setCart([]);
    setCartRestaurantId(null);
    setFavorites(EMPTY_FAVORITES);
    await AsyncStorage.multiRemove(["giftly_token", "giftly_user"]);
  };

  const addToCart = (item: GiftCartItem, restaurantId: string) => {
    if (cartRestaurantId && cartRestaurantId !== restaurantId) {
      setCart([item]);
      setCartRestaurantId(restaurantId);
      return;
    }
    setCartRestaurantId(restaurantId);
    setCart((prev) => {
      const existing = prev.find((i) => i.menuItemId === item.menuItemId);
      if (existing) {
        return prev.map((i) =>
          i.menuItemId === item.menuItemId ? { ...i, quantity: i.quantity + item.quantity } : i
        );
      }
      return [...prev, item];
    });
  };

  const removeFromCart = (menuItemId: string) => {
    setCart((prev) => prev.filter((i) => i.menuItemId !== menuItemId));
    if (cart.length <= 1) setCartRestaurantId(null);
  };

  const updateCartQuantity = (menuItemId: string, quantity: number) => {
    setCart((prev) => prev.map((i) => i.menuItemId === menuItemId ? { ...i, quantity } : i));
  };

  const clearCart = () => {
    setCart([]);
    setCartRestaurantId(null);
  };

  const updateUser = async (updates: Partial<User>) => {
    const updated = await apiPatch("/users/me", updates);
    setUser(updated);
    await AsyncStorage.setItem("giftly_user", JSON.stringify(updated));
  };

  // Refresh full /users/me on login (in case the cached user is missing the new fields).
  useEffect(() => {
    if (!token || !user) return;
    apiGet("/users/me").then((fresh) => {
      setUser(fresh);
      AsyncStorage.setItem("giftly_user", JSON.stringify(fresh)).catch(() => {});
    }).catch(() => {});
  }, [token]);

  const refreshFavorites = useCallback(async () => {
    if (!tokenRef.current) {
      setFavorites(EMPTY_FAVORITES);
      return;
    }
    try {
      const data = await apiGet("/users/me/favorites");
      setFavorites(data);
    } catch {}
  }, [apiGet]);

  useEffect(() => {
    if (token) refreshFavorites();
    else setFavorites(EMPTY_FAVORITES);
  }, [token, refreshFavorites]);

  const toggleFavoriteRestaurant = useCallback(async (restaurantId: string) => {
    const isFav = favorites.restaurantIds.includes(restaurantId);
    // optimistic update
    setFavorites((prev) => ({
      ...prev,
      restaurantIds: isFav
        ? prev.restaurantIds.filter((id) => id !== restaurantId)
        : [...prev.restaurantIds, restaurantId],
    }));
    try {
      if (isFav) await apiDelete(`/users/me/favorites/restaurants/${restaurantId}`);
      else await apiPost(`/users/me/favorites/restaurants/${restaurantId}`, {});
      await refreshFavorites();
    } catch {
      await refreshFavorites();
    }
  }, [favorites.restaurantIds, apiDelete, apiPost, refreshFavorites]);

  const toggleFavoriteMenuItem = useCallback(async (menuItemId: string) => {
    const isFav = favorites.menuItemIds.includes(menuItemId);
    setFavorites((prev) => ({
      ...prev,
      menuItemIds: isFav
        ? prev.menuItemIds.filter((id) => id !== menuItemId)
        : [...prev.menuItemIds, menuItemId],
    }));
    try {
      if (isFav) await apiDelete(`/users/me/favorites/menu-items/${menuItemId}`);
      else await apiPost(`/users/me/favorites/menu-items/${menuItemId}`, {});
      await refreshFavorites();
    } catch {
      await refreshFavorites();
    }
  }, [favorites.menuItemIds, apiDelete, apiPost, refreshFavorites]);

  const isFavoriteRestaurant = useCallback((id: string) => favorites.restaurantIds.includes(id), [favorites.restaurantIds]);
  const isFavoriteMenuItem = useCallback((id: string) => favorites.menuItemIds.includes(id), [favorites.menuItemIds]);

  const addSavedCard = useCallback(async (input: { number: string; expiry: string; name: string; isDefault?: boolean }) => {
    const digits = input.number.replace(/\D/g, "");
    const last4 = digits.slice(-4);
    const brand = detectCardBrand(digits);
    const id = `card_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const card: SavedCard = {
      id,
      brand,
      last4,
      expiry: input.expiry,
      name: input.name.trim(),
      isDefault: false,
    };
    setSavedCards((prev) => {
      const shouldDefault = input.isDefault || prev.length === 0;
      const next = shouldDefault
        ? [...prev.map((c) => ({ ...c, isDefault: false })), { ...card, isDefault: true }]
        : [...prev, card];
      return next;
    });
    return { ...card, isDefault: input.isDefault || savedCards.length === 0 };
  }, [savedCards.length]);

  const deleteSavedCard = useCallback(async (id: string) => {
    setSavedCards((prev) => {
      const removed = prev.find((c) => c.id === id);
      const next = prev.filter((c) => c.id !== id);
      if (removed?.isDefault && next.length > 0 && !next.some((c) => c.isDefault)) {
        next[0] = { ...next[0], isDefault: true };
      }
      return next;
    });
  }, []);

  const setDefaultCard = useCallback(async (id: string) => {
    setSavedCards((prev) => prev.map((c) => ({ ...c, isDefault: c.id === id })));
  }, []);

  const defaultCard = useMemo(() => savedCards.find((c) => c.isDefault) || null, [savedCards]);

  const fetchPublicProfile = useCallback(async (e164Phone: string): Promise<PublicProfile> => {
    try {
      return await apiGet(`/users/by-phone/${encodeURIComponent(e164Phone)}/public-profile`);
    } catch {
      return { exists: false };
    }
  }, [apiGet]);

  const value = useMemo(
    () => ({
      user, token, isLoading, cart, cartRestaurantId, browseFilters,
      setBrowseFilters, resetBrowseFilters, lastLocation, setLastLocation,
      favorites, refreshFavorites, toggleFavoriteRestaurant, toggleFavoriteMenuItem,
      isFavoriteRestaurant, isFavoriteMenuItem, fetchPublicProfile,
      savedCards, addSavedCard, deleteSavedCard, setDefaultCard, defaultCard,
      login, logout, sendOtp, addToCart, removeFromCart, updateCartQuantity, clearCart,
      updateUser, apiGet, apiPost, apiPatch, apiDelete,
    }),
    [user, token, isLoading, cart, cartRestaurantId, browseFilters, lastLocation, favorites,
     refreshFavorites, toggleFavoriteRestaurant, toggleFavoriteMenuItem,
     isFavoriteRestaurant, isFavoriteMenuItem, fetchPublicProfile,
     savedCards, addSavedCard, deleteSavedCard, setDefaultCard, defaultCard,
     apiGet, apiPost, apiPatch, apiDelete]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
