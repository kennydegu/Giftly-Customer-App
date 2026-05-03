import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useContext, useState, useEffect, useMemo, useRef, ReactNode } from "react";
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
}

const BROWSE_FILTERS_KEY = "giftly_browse_filters";
const LAST_LOCATION_KEY = "giftly_last_location";

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [cart, setCart] = useState<GiftCartItem[]>([]);
  const [cartRestaurantId, setCartRestaurantId] = useState<string | null>(null);
  const [browseFilters, setBrowseFiltersState] = useState<BrowseFilters>(DEFAULT_BROWSE_FILTERS);
  const [filtersHydrated, setFiltersHydrated] = useState(false);
  const [lastLocation, setLastLocationState] = useState<LastLocation | null>(null);

  useEffect(() => {
    const restore = async () => {
      try {
        const [savedToken, savedUser, savedFilters, savedLocation] = await Promise.all([
          AsyncStorage.getItem("giftly_token"),
          AsyncStorage.getItem("giftly_user"),
          AsyncStorage.getItem(BROWSE_FILTERS_KEY),
          AsyncStorage.getItem(LAST_LOCATION_KEY),
        ]);
        if (savedToken && savedUser) {
          setToken(savedToken);
          setUser(JSON.parse(savedUser));
        }
        if (savedFilters) {
          try {
            const parsed = JSON.parse(savedFilters);
            setBrowseFiltersState({ ...DEFAULT_BROWSE_FILTERS, ...parsed });
          } catch {
            // ignore malformed
          }
        }
        if (savedLocation) {
          try {
            const parsed = JSON.parse(savedLocation);
            if (parsed && typeof parsed.lat === "number" && typeof parsed.lng === "number") {
              setLastLocationState(parsed);
            }
          } catch {}
        }
      } catch (e) {
        // ignore
      } finally {
        setFiltersHydrated(true);
        setIsLoading(false);
      }
    };
    restore();
  }, []);

  useEffect(() => {
    if (!filtersHydrated) return;
    AsyncStorage.setItem(BROWSE_FILTERS_KEY, JSON.stringify(browseFilters)).catch(() => {});
  }, [browseFilters, filtersHydrated]);

  // Register for push notifications once per authenticated user (native only).
  // Keyed by user.id so a different user (or re-login) re-registers.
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
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ token: expoToken, platform: Platform.OS }),
        });
      } catch {
        // Never break the app over push registration.
      }
    })();
  }, [user, token]);

  const setLastLocation = (loc: LastLocation | null) => {
    setLastLocationState(loc);
    if (loc) {
      AsyncStorage.setItem(LAST_LOCATION_KEY, JSON.stringify(loc)).catch(() => {});
    } else {
      AsyncStorage.removeItem(LAST_LOCATION_KEY).catch(() => {});
    }
  };

  const setBrowseFilters = (
    updater: BrowseFilters | ((prev: BrowseFilters) => BrowseFilters)
  ) => {
    setBrowseFiltersState((prev) =>
      typeof updater === "function" ? (updater as (p: BrowseFilters) => BrowseFilters)(prev) : updater
    );
  };

  const resetBrowseFilters = () => {
    setBrowseFiltersState(DEFAULT_BROWSE_FILTERS);
  };

  const apiGet = async (path: string) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}${path}`, { headers });
    if (!res.ok) throw new Error(`API error: ${res.status}`);
    return res.json();
  };

  const apiPost = async (path: string, body: any) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `API error: ${res.status}`);
    }
    return res.json();
  };

  const apiPatch = async (path: string, body: any) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}${path}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`API error: ${res.status}`);
    return res.json();
  };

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
    setCart((prev) =>
      prev.map((i) => i.menuItemId === menuItemId ? { ...i, quantity } : i)
    );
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

  const value = useMemo(
    () => ({
      user,
      token,
      isLoading,
      cart,
      cartRestaurantId,
      browseFilters,
      setBrowseFilters,
      resetBrowseFilters,
      lastLocation,
      setLastLocation,
      login,
      logout,
      sendOtp,
      addToCart,
      removeFromCart,
      updateCartQuantity,
      clearCart,
      updateUser,
      apiGet,
      apiPost,
      apiPatch,
    }),
    [user, token, isLoading, cart, cartRestaurantId, browseFilters, lastLocation]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
