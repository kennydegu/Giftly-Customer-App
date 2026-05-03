import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import {
  Caveat_400Regular,
  Caveat_500Medium,
  Caveat_700Bold,
} from "@expo-google-fonts/caveat";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppProvider } from "@/context/AppContext";
import { setBaseUrl } from "@workspace/api-client-react";
import { StripeProvider } from "@/lib/stripe";

const STRIPE_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || "";

SplashScreen.preventAutoHideAsync();

if (process.env.EXPO_PUBLIC_DOMAIN) {
  setBaseUrl(`https://${process.env.EXPO_PUBLIC_DOMAIN}`);
}

const queryClient = new QueryClient();

function RootLayoutNav() {
  return (
    <Stack screenOptions={{ headerShown: false, animation: "slide_from_right" }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="occasion/[occasion]" options={{ presentation: "card" }} />
      <Stack.Screen name="restaurant/[id]" options={{ presentation: "card" }} />
      <Stack.Screen name="item/[id]" options={{ presentation: "card" }} />
      <Stack.Screen name="gift-builder" options={{ presentation: "card" }} />
      <Stack.Screen name="checkout" options={{ presentation: "card" }} />
      <Stack.Screen name="group-gift-share" options={{ presentation: "card" }} />
      <Stack.Screen name="group-gift/[shareCode]" options={{ presentation: "card" }} />
      <Stack.Screen name="payment-methods" options={{ presentation: "card" }} />
      <Stack.Screen name="gift-confirmation" options={{ presentation: "card" }} />
      <Stack.Screen name="gift-reveal/[id]" options={{ presentation: "card" }} />
      <Stack.Screen name="merchant" options={{ presentation: "card" }} />
      <Stack.Screen name="cover-tab" options={{ presentation: "card" }} />
      <Stack.Screen name="location-search" options={{ presentation: "card" }} />
      <Stack.Screen name="nearby" options={{ presentation: "card" }} />
      <Stack.Screen name="account-details" options={{ presentation: "card" }} />
      <Stack.Screen name="privacy-sharing" options={{ presentation: "card" }} />
      <Stack.Screen name="notifications" options={{ presentation: "card" }} />
      <Stack.Screen name="help-support" options={{ presentation: "card" }} />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Caveat_400Regular,
    Caveat_500Medium,
    Caveat_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  const tree = (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <AppProvider>
            <GestureHandlerRootView style={{ flex: 1 }}>
              <StatusBar style="dark" />
              <RootLayoutNav />
            </GestureHandlerRootView>
          </AppProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );

  if (STRIPE_PUBLISHABLE_KEY) {
    return (
      <StripeProvider
        publishableKey={STRIPE_PUBLISHABLE_KEY}
        merchantIdentifier="merchant.com.giftly"
      >
        {tree}
      </StripeProvider>
    );
  }
  return tree;
}
