import React from "react";

export function StripeProvider(props: { children?: React.ReactNode }) {
  return props.children as any;
}

export function useStripe() {
  return {
    initPaymentSheet: async () => ({ error: { message: "Stripe is not available on web" } }),
    presentPaymentSheet: async () => ({ error: { message: "Stripe is not available on web" } }),
  } as any;
}

export const PlatformPay = {
  ButtonType: { Pay: 0, Plain: 1, Buy: 2, Donate: 3, Checkout: 4, Subscribe: 5 },
  ButtonStyle: { White: 0, WhiteOutline: 1, Black: 2, Automatic: 3 },
  PaymentType: { Immediate: "Immediate", Recurring: "Recurring", Deferred: "Deferred" },
} as const;

export function PlatformPayButton(_props: any) {
  return null;
}

export async function isPlatformPaySupported(): Promise<boolean> {
  return false;
}

export async function confirmPlatformPayPayment(): Promise<{ error: { code: string; message: string } }> {
  return { error: { code: "Failed", message: "Platform Pay is not available on web" } };
}
