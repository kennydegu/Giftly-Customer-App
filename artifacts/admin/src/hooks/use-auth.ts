import { useState } from "react";
import { useMutation } from "@tanstack/react-query";

export function useAuth() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(
    () => !!localStorage.getItem("giftbite_admin_token")
  );

  const loginMutation = useMutation({
    mutationFn: async (password: string) => {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password })
      });
      if (!res.ok) throw new Error("Invalid password");
      return res.json() as Promise<{ token: string }>;
    },
    onSuccess: (data) => {
      localStorage.setItem("giftbite_admin_token", data.token);
      setIsAuthenticated(true);
    }
  });

  const logout = () => {
    localStorage.removeItem("giftbite_admin_token");
    setIsAuthenticated(false);
  };

  return {
    isAuthenticated,
    isLoading: false,
    login: loginMutation.mutateAsync,
    isLoggingIn: loginMutation.isPending,
    logout,
  };
}
