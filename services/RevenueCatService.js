import { Platform } from 'react-native'
import Purchases from 'react-native-purchases'
import Constants from 'expo-constants'

const API_KEY = Platform.select({
  ios: Constants.expoConfig.extra.REVENUECAT_APPLE_API_KEY,
  android: Constants.expoConfig.extra.REVENUECAT_GOOGLE_API_KEY,
})
const ENTITLEMENT_ID = Constants.expoConfig.extra.REVENUECAT_ENTITLEMENT_ID

export async function initRevenueCat(userId) {
  Purchases.configure({ apiKey: API_KEY, appUserID: userId })
}

export async function checkPremiumEntitlement() {
  const customerInfo = await Purchases.getCustomerInfo()
  return customerInfo.entitlements.active[ENTITLEMENT_ID] !== undefined
}

export function addEntitlementListener(onEntitlementChange) {
  const listener = Purchases.addCustomerInfoUpdateListener((customerInfo) => {
    const isPremium = customerInfo.entitlements.active[ENTITLEMENT_ID] !== undefined
    onEntitlementChange(isPremium)
  })
  return listener
}

export async function restorePurchases() {
  const customerInfo = await Purchases.restorePurchases()
  return customerInfo.entitlements.active[ENTITLEMENT_ID] !== undefined
}
