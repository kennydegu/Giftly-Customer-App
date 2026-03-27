import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useContext, useState, useEffect, useMemo, ReactNode } from "react";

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

interface AppContextValue {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  cart: GiftCartItem[];
  cartRestaurantId: string | null;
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

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [cart, setCart] = useState<GiftCartItem[]>([]);
  const [cartRestaurantId, setCartRestaurantId] = useState<string | null>(null);

  useEffect(() => {
    const restore = async () => {
      try {
        const [savedToken, savedUser] = await Promise.all([
          AsyncStorage.getItem("giftbite_token"),
          AsyncStorage.getItem("giftbite_user"),
        ]);
        if (savedToken && savedUser) {
          setToken(savedToken);
          setUser(JSON.parse(savedUser));
        }
      } catch (e) {
        // ignore
      } finally {
        setIsLoading(false);
      }
    };
    restore();
  }, []);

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
    await AsyncStorage.setItem("giftbite_token", data.token);
    await AsyncStorage.setItem("giftbite_user", JSON.stringify(data.user));
  };

  const logout = async () => {
    setToken(null);
    setUser(null);
    setCart([]);
    setCartRestaurantId(null);
    await AsyncStorage.multiRemove(["giftbite_token", "giftbite_user"]);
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
    await AsyncStorage.setItem("giftbite_user", JSON.stringify(updated));
  };

  const value = useMemo(
    () => ({
      user,
      token,
      isLoading,
      cart,
      cartRestaurantId,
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
    [user, token, isLoading, cart, cartRestaurantId]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
