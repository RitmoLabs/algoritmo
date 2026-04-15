import React from "react";
import RevenueCatUI from "react-native-purchases-ui";

export default function PaywallScreen({ onPurchaseComplete }) {
  return (
    <RevenueCatUI.Paywall
      onPurchaseCompleted={() => onPurchaseComplete()}
      onRestoreCompleted={() => onPurchaseComplete()}
    />
  );
}
