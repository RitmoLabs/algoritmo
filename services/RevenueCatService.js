import Constants from "expo-constants";
import { Platform } from "react-native";
import Purchases from "react-native-purchases";

const API_KEY = Platform.select({
  ios: Constants.expoConfig.extra.REVENUECAT_APPLE_API_KEY,
  android: Constants.expoConfig.extra.REVENUECAT_GOOGLE_API_KEY,
});
const ENTITLEMENT_ID = Constants.expoConfig.extra.REVENUECAT_ENTITLEMENT_ID;
let isConfigured = false;

export async function initRevenueCat(userId) {
  if (!isConfigured) {
    Purchases.configure({ apiKey: API_KEY, appUserID: userId || null });
    isConfigured = true;
    return;
  }

  if (userId) {
    await Purchases.logIn(userId);
  } else {
    await Purchases.logOut();
  }
}

export async function checkPremiumEntitlement() {
  const customerInfo = await Purchases.getCustomerInfo();
  return customerInfo.entitlements.active[ENTITLEMENT_ID] !== undefined;
}

export function addEntitlementListener(onEntitlementChange) {
  const listener = Purchases.addCustomerInfoUpdateListener((customerInfo) => {
    const isPremium =
      customerInfo.entitlements.active[ENTITLEMENT_ID] !== undefined;
    onEntitlementChange(isPremium);
  });
  return listener;
}

export async function restorePurchases() {
  const customerInfo = await Purchases.restorePurchases();
  return customerInfo.entitlements.active[ENTITLEMENT_ID] !== undefined;
}
