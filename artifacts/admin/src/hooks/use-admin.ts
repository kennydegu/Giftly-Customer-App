import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchApi, Stats, Restaurant, MenuItem, User, Gift, GroupGift } from "@/lib/api";

// Stats
export function useDashboardStats() {
  return useQuery({
    queryKey: ["admin", "stats"],
    queryFn: () => fetchApi<Stats>("/stats"),
  });
}

// Restaurants
export function useRestaurants(params?: { q?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: ["admin", "restaurants", params],
    queryFn: () => {
      const qs = new URLSearchParams(params as any).toString();
      return fetchApi<{ restaurants: Restaurant[]; total: number }>(`/restaurants?${qs}`);
    },
  });
}

export function useCreateRestaurant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<Restaurant>) => fetchApi<{ restaurant: Restaurant }>("/restaurants", {
      method: "POST",
      body: JSON.stringify(data),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "restaurants"] }),
  });
}

export function useUpdateRestaurant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: Partial<Restaurant> & { id: string }) => fetchApi<{ restaurant: Restaurant }>(`/restaurants/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "restaurants"] }),
  });
}

export function useDeleteRestaurant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchApi<{ success: boolean }>(`/restaurants/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "restaurants"] }),
  });
}

// Menu Items
export function useMenuItems(restaurantId: string) {
  return useQuery({
    queryKey: ["admin", "menu-items", restaurantId],
    queryFn: () => fetchApi<{ items: MenuItem[]; total: number }>(`/menu-items?restaurantId=${restaurantId}`),
    enabled: !!restaurantId,
  });
}

export function useCreateMenuItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<MenuItem>) => fetchApi<{ item: MenuItem }>("/menu-items", {
      method: "POST",
      body: JSON.stringify(data),
    }),
    onSuccess: (_, variables) => queryClient.invalidateQueries({ queryKey: ["admin", "menu-items", variables.restaurantId] }),
  });
}

export function useUpdateMenuItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: Partial<MenuItem> & { id: string }) => fetchApi<{ item: MenuItem }>(`/menu-items/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
    onSuccess: (_, variables) => queryClient.invalidateQueries({ queryKey: ["admin", "menu-items", variables.restaurantId] }),
  });
}

export function useDeleteMenuItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, restaurantId }: { id: string, restaurantId: string }) => fetchApi<{ success: boolean }>(`/menu-items/${id}`, { method: "DELETE" }),
    onSuccess: (_, variables) => queryClient.invalidateQueries({ queryKey: ["admin", "menu-items", variables.restaurantId] }),
  });
}

// Users
export function useUsers(params?: { q?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: ["admin", "users", params],
    queryFn: () => {
      const qs = new URLSearchParams(params as any).toString();
      return fetchApi<{ users: User[]; total: number }>(`/users?${qs}`);
    },
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: Partial<User> & { id: string }) => fetchApi<{ user: User }>(`/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
  });
}

// Gifts
export function useGifts(params?: { status?: string; page?: number; limit?: number; restaurantId?: string }) {
  return useQuery({
    queryKey: ["admin", "gifts", params],
    queryFn: () => {
      const qs = new URLSearchParams(params as any).toString();
      return fetchApi<{ gifts: Gift[]; total: number }>(`/gifts?${qs}`);
    },
  });
}

export function useRefundGift() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchApi<{ gift: Gift }>(`/gifts/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "refunded" }),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "gifts"] }),
  });
}

// Group Gifts
export function useGroupGifts(params?: { status?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: ["admin", "group-gifts", params],
    queryFn: () => {
      const qsParams = new URLSearchParams();
      if (params?.status) qsParams.set("status", params.status);
      if (params?.page != null) qsParams.set("page", String(params.page));
      if (params?.limit != null) qsParams.set("limit", String(params.limit));
      const qs = qsParams.toString();
      return fetchApi<{ groupGifts: GroupGift[]; total: number }>(
        qs ? `/group-gifts?${qs}` : `/group-gifts`,
      );
    },
  });
}
