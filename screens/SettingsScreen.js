import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import * as IntentLauncher from "expo-intent-launcher";
import { LinearGradient } from "expo-linear-gradient";
import * as Location from "expo-location";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import PermissionEducationModal from "../components/PermissionEducationModal";
import { showToast } from "../components/ToastConfig";
import LocationService from "../services/LocationService";
import { useInitialDataStore } from "../store/initialDataStore";
import { usePlaylistsStore } from "../store/playlistsStore";
import { useSettingsStore } from "../store/settingsStore";
import { supabase } from "../supabase";

export default function SettingsScreen({ navigation }) {
  const {
    isToggleWeatherEnabled,
    isToggleLocationEnabled,
    setToggleWeatherEnabled,
    setToggleLocationEnabled,
    clearSettings,
  } = useSettingsStore();

  const { clearPlaylists } = usePlaylistsStore();
  const { initialUserSettings, initialIsPremium } = useInitialDataStore();

  const [locationLoader, setLocationLoader] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [modalStep, setModalStep] = useState(1);
  const [promoCode, setPromoCode] = useState("");
  const [zipCode, setZipCode] = useState(initialUserSettings?.zip_code ?? "");
  const [userSettings, setUserSettings] = useState(initialUserSettings ?? null);
  const [isLoading, setIsLoading] = useState(!initialUserSettings);
  const [isPremium, setIsPremium] = useState(initialIsPremium ?? false);

  useEffect(() => {
    if (initialUserSettings) {
      setUserSettings(initialUserSettings);
      setZipCode(initialUserSettings.zip_code ?? "");
      setIsPremium(initialIsPremium);
      setIsLoading(false);
    } else {
      loadUserSettings();
      checkPremiumStatus();
    }
    checkCurrentPermissions();
  }, []);

  const handleNavigateToHome = () => {
    navigation.navigate("MainTabs");
  };
  const loadUserSettings = async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from("user_settings")
        .select("*")
        .eq("user_id", user.id)
        .single();

      if (data && !error) {
        setUserSettings(data);

        setToggleWeatherEnabled(data.weather_enabled);
        setToggleLocationEnabled(data.location_enabled);
        setZipCode(data.zip_code);
      }
    } catch (error) {
      console.error("Error loading user settings:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const checkPremiumStatus = async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from("user_subscriptions")
        .select("is_active, expires_at")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .gte("expires_at", new Date().toISOString())
        .single();

      setIsPremium(!!data);
    } catch (error) {
      console.error("Error checking premium status:", error);
      setIsPremium(false);
    }
  };

  const toggleWeather = async (value) => {
    setToggleWeatherEnabled(value);
    await saveUserSettings({ weather_enabled: value });
  };

  const handleZipCodeChange = async (text) => {
    const cleanedZip = text.replace(/[^0-9]/g, "").slice(0, 5);
    setZipCode(cleanedZip);

    if (cleanedZip.length === 5) {
      await saveUserSettings({ zip_code: cleanedZip });

      if (!isToggleWeatherEnabled) {
        setToggleWeatherEnabled(true);
        await saveUserSettings({ weather_enabled: true });
      }
    }
  };
  const checkCurrentPermissions = async () => {
    try {
      const { status: foregroundStatus } =
        await Location.getForegroundPermissionsAsync();
      const { status: backgroundStatus } =
        await Location.getBackgroundPermissionsAsync();

      console.log(
        "📍 Current permissions - Foreground:",
        foregroundStatus,
        "Background:",
        backgroundStatus
      );

      // Update local state based on actual permissions
      if (foregroundStatus === "granted") {
        setToggleLocationEnabled(true);
      }
    } catch (error) {
      console.error("❌ Error checking permissions:", error);
    }
  };
  const handlePermissionModalContinue = async () => {
    try {
      if (modalStep === 1) {
        console.log(
          "📍 Step 1: Closing modal first, then requesting foreground permission"
        );

        // Close the modal FIRST and wait for it to fully animate out
        setModalVisible(false);

        // Wait for modal to close completely before showing system dialog
        setTimeout(async () => {
          console.log("📍 Now requesting foreground permissions...");
          const { status } = await Location.requestForegroundPermissionsAsync();
          const foregroundGranted = status === "granted";
          console.log("📍 Foreground permission result:", foregroundGranted);

          if (foregroundGranted) {
            console.log(
              "✅ Foreground permission granted, showing step 2 modal"
            );
            // Show step 2 modal - system popup is now closed
            setModalStep(2);
            setModalVisible(true);
          } else {
            console.warn("⚠️ Foreground permission denied");
            // Save settings and mark as completed
            await saveUserSettings({
              location_enabled: false, // Use location_enabled instead of location_tracking
            });
            await AsyncStorage.setItem("completed_permission_flow", "true");
          }
        }, 400); // Wait for modal animation
      } else {
        console.log(
          "📍 Step 2: Closing modal first, then requesting background permission"
        );

        // Close the modal FIRST and wait for it to fully animate out
        setModalVisible(false);

        // Wait for modal to close completely before showing system dialog
        setTimeout(async () => {
          const {
            data: { user },
          } = await supabase.auth.getUser();
          console.log("📍 Now requesting background permissions...");

          // Request background permission specifically
          let backgroundGranted = false;
          try {
            const { status } =
              await Location.requestBackgroundPermissionsAsync();
            backgroundGranted = status === "granted";
            setToggleLocationEnabled(backgroundGranted);
            console.log("📍 Background permission result:", backgroundGranted);
          } catch (error) {
            console.error("❌ Error requesting background permission:", error);
          }

          // Save the user's preference to settings - use location_enabled
          await saveUserSettings({
            location_enabled: true, // Use location_enabled
          });

          // Store background permission status in AsyncStorage instead
          await AsyncStorage.setItem(
            "has_background_permission",
            backgroundGranted ? "true" : "false"
          );

          if (backgroundGranted) {
            console.log("✅ Background permission granted, starting tracking");
            await LocationService.startBackgroundTracking(user.id);
          } else {
            console.warn("⚠️ Background permission denied - limited tracking");
            // Start with foreground-only tracking
            await LocationService.startBackgroundTracking(user.id);
          }

          await AsyncStorage.setItem("completed_permission_flow", "true");
        }, 400); // Wait for modal animation
      }
    } catch (error) {
      console.error("❌ Error handling permissions:", error);
    }
  };

  const saveUserSettings = async (updates) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { error } = await supabase.from("user_settings").upsert({
        user_id: user.id,
        ...userSettings,
        ...updates,
        updated_at: new Date().toISOString(),
      });

      if (error) {
        console.error("Error saving settings:", error);
        return false;
      }

      setUserSettings((prev) => ({ ...prev, ...updates }));

      // Also update the local state for location_enabled
      if (updates.location_enabled !== undefined) {
        setToggleLocationEnabled(updates.location_enabled);
      }

      return true;
    } catch (error) {
      console.error("Error saving settings:", error);
      return false;
    } finally {
      setLocationLoader(false);
    }
  };

  // Enhanced toggleLocation function to properly handle permissions
  const toggleLocation = async (value) => {
    setLocationLoader(true);
    if (value) {
      // Show education modal first
      setModalStep(1);
      setModalVisible(true);
    } else {
      // Disable location - remove system permissions
      try {
        // Stop location tracking first
        await LocationService.stopTracking();

        // Remove location permissions from the system
        // Note: We can't actually revoke permissions programmatically on iOS/Android
        // But we can stop using them and guide user to system settings
        console.log("📍 Location tracking disabled, stopping all tracking");

        // Update local state
        setToggleLocationEnabled(false);

        // Save to database
        await saveUserSettings({ location_enabled: false });

        // Show alert about manual permission removal
        Alert.alert(
          "Location Disabled",
          "Location tracking has been stopped. To completely remove location permissions, please go to your device Settings > Privacy > Location Services and update RITMO's permissions.",
          [
            {
              text: "Open Settings",
              onPress: () => openAppSettings(),
            },
            { text: "Cancel", style: "cancel" },
          ]
        );

        if (!zipCode) {
          Alert.alert(
            "Weather Settings",
            "Please set a zipcode to continue using weather-based recommendations.",
            [{ text: "OK" }]
          );
        }
      } catch (error) {
        console.error("❌ Error disabling location:", error);
      }
    }
  };
  const openAppSettings = () => {
    if (Platform.OS === "ios") {
      Linking.openURL("app-settings:");
    } else {
      const pkg = Application.applicationId;

      IntentLauncher.startActivityAsync(
        IntentLauncher.ActivityAction.APPLICATION_DETAILS_SETTINGS,
        { data: `package:${pkg}` }
      );
    }
  };

  const handlePromoRedeem = async () => {
    const isConnected = true;
    if (!isConnected) {
      showToast("info", "Info", "No Internet Connection");

      return;
    }

    const code = promoCode.trim().toUpperCase();

    if (!code) {
      Alert.alert("Invalid Code", "Please enter a promo code.");
      return;
    }

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        Alert.alert("Error", "Please log in to redeem promo codes.");
        return;
      }

      setIsLoading(true);

      const { data: promoData, error: promoError } = await supabase
        .from("promo_codes")
        .select("*")
        .eq("code", code)
        .eq("is_active", true)
        .gte("expires_at", new Date().toISOString())
        .single();

      if (promoError || !promoData) {
        Alert.alert(
          "Invalid Code",
          "This promo code is invalid or has expired."
        );
        return;
      }

      if (promoData.max_uses && promoData.times_used >= promoData.max_uses) {
        Alert.alert(
          "Code Expired",
          "This promo code has reached its usage limit."
        );
        return;
      }

      const { data: existingRedemption } = await supabase
        .from("promo_redemptions")
        .select("*")
        .eq("user_id", user.id)
        .eq("promo_code", code)
        .single();

      if (existingRedemption) {
        Alert.alert(
          "Already Used",
          "You have already redeemed this promo code."
        );
        return;
      }

      const { error: redemptionError } = await supabase
        .from("promo_redemptions")
        .insert({
          user_id: user.id,
          promo_code: code,
          redeemed_at: new Date().toISOString(),
        });

      if (redemptionError) {
        console.error("Redemption error:", redemptionError);
      }

      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + promoData.duration_days);

      const { error: subscriptionError } = await supabase
        .from("user_subscriptions")
        .upsert({
          user_id: user.id,
          promo_code: code,
          is_active: true,
          expires_at: expiresAt.toISOString(),
          created_at: new Date().toISOString(),
        });

      if (subscriptionError) {
        const { error: insertError } = await supabase
          .from("user_subscriptions")
          .insert({
            user_id: user.id,
            promo_code: code,
            is_active: true,
            expires_at: expiresAt.toISOString(),
            created_at: new Date().toISOString(),
          });

        if (insertError) {
          throw new Error("Failed to activate premium");
        }
      }

      await supabase
        .from("promo_codes")
        .update({
          times_used: (promoData.times_used || 0) + 1,
        })
        .eq("code", code);

      Alert.alert(
        "🎉 Success!",
        `Promo code applied! You now have premium access until ${expiresAt.toLocaleDateString()}.`,
        [{ text: "OK" }]
      );

      setPromoCode("");
      setIsPremium(true);
    } catch (error) {
      console.error("Promo redemption error:", error);
      Alert.alert("Error", "Failed to redeem promo code. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    Alert.alert("Logout", "Are you sure you want to logout?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Logout",
        style: "destructive",
        onPress: async () => {
          try {
            const { error } = await supabase.auth.signOut();
            if (error) throw error;

            // Stop location tracking if it's running
            if (isToggleLocationEnabled) {
              await LocationService.stopTracking();
            }

            // Clear Zustand stores
            clearSettings();
            clearPlaylists();

            // Reset local component state
            setUserSettings(null);
            setIsPremium(false);
            setZipCode("");

            console.log("✅ Logout successful - store cleared");

            // Optional: Navigate to login screen
            // navigation.navigate('Login');
          } catch (err) {
            console.error("Logout error:", err);
            Alert.alert("Error", "Failed to logout. Please try again.");
          }
        },
      },
    ]);
  };

  const handleSpotifyReconnect = () => {
    Alert.alert(
      "Reconnect Spotify",
      "This will open Spotify to reconnect your account. You'll be redirected back to RITMO after reconnecting.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reconnect",
          onPress: async () => {
            try {
              // Sign out and let user sign in again
              await supabase.auth.signOut();
              // Navigation will automatically switch to AuthStack
            } catch (error) {
              console.error("Error during Spotify reconnect:", error);
              Alert.alert(
                "Error",
                "Failed to reconnect Spotify. Please try again."
              );
            }
          },
        },
      ]
    );
  };

  if (isLoading) {
    return (
      <LinearGradient
        colors={["#040306", "#131624"]}
        style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
      >
        <Image
          source={require("../assets/images/splash.png")}
          style={{ width: 150, height: 150, marginBottom: 20 }}
          resizeMode="contain"
        />
        <ActivityIndicator size="large" color="#1DB954" />
      </LinearGradient>
    );
  }

  return (
    <LinearGradient colors={["#040306", "#131624"]} style={styles.container}>
      <KeyboardAvoidingView style={styles.container} behavior="padding">
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.header}>
            <Text style={styles.title}>Settings</Text>

            {isPremium && (
              <View style={styles.premiumBadge}>
                <Text style={styles.premiumBadgeText}>⭐ PREMIUM</Text>
              </View>
            )}
            <Pressable onPress={handleNavigateToHome}>
              <MaterialCommunityIcons name={"home"} size={25} color={"#fff"} />
            </Pressable>
          </View>

          {/* Recommendation Settings */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Recommendation Settings</Text>

            {/* Location-based Recommendations */}
            <View style={styles.settingRow}>
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingText}>
                  Location-based recommendations
                </Text>
                <Text style={styles.settingDescription}>
                  Uses GPS location to create context-aware playlists
                </Text>
                <Text style={styles.settingRequirement}>
                  {Platform.OS === "ios"
                    ? 'Requires "Always" location permission'
                    : "Requires location permission"}
                </Text>

                {/* <Pressable
                  onPress={debugPermissions}
                  style={styles.debugButton}
                >
                  <Text style={styles.debugButtonText}>Debug Permissions</Text>
                </Pressable>

               
                <Pressable
                  onPress={triggerPermissionDirectly}
                  style={styles.debugButton}
                >
                  <Text style={styles.debugButtonText}>
                    Request Permission Directly
                  </Text>
                </Pressable> */}
              </View>
              {locationLoader && (
                <ActivityIndicator size="small" color="#1DB954" />
              )}
              {!locationLoader && (
                <Switch
                  value={isToggleLocationEnabled}
                  onValueChange={toggleLocation}
                  trackColor={{ false: "#767577", true: "#1DB954" }}
                  thumbColor={isToggleLocationEnabled ? "#ffffff" : "#f4f3f4"}
                />
              )}
            </View>

            {/* Weather-based Recommendations */}
            <View style={styles.settingRow}>
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingText}>
                  Weather-based recommendations
                </Text>
                <Text style={styles.settingDescription}>
                  Adjusts music based on current weather conditions
                </Text>
                {isToggleLocationEnabled ? (
                  <Text style={styles.settingRequirement}>
                    Using GPS location for weather
                  </Text>
                ) : (
                  <Text style={styles.settingRequirement}>
                    Requires zipcode when location is off
                  </Text>
                )}
              </View>
              <Switch
                value={isToggleWeatherEnabled}
                onValueChange={toggleWeather}
                trackColor={{ false: "#767577", true: "#1DB954" }}
                thumbColor={isToggleWeatherEnabled ? "#ffffff" : "#f4f3f4"}
                disabled={!isToggleLocationEnabled && !zipCode}
              />
            </View>

            {/* Zipcode Input */}
            {!isToggleWeatherEnabled && !locationLoader && (
              <View style={styles.zipCodeContainer}>
                <Text style={styles.zipCodeLabel}>Zipcode for Weather</Text>
                <TextInput
                  placeholder="Enter your 5-digit zipcode"
                  placeholderTextColor="#888"
                  value={zipCode}
                  onChangeText={handleZipCodeChange}
                  style={styles.zipCodeInput}
                  keyboardType="number-pad"
                  maxLength={5}
                />
                <Text style={styles.zipCodeHelp}>
                  Used for weather-based recommendations when location is off
                </Text>
              </View>
            )}
          </View>

          {/* Account Settings */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Account</Text>

            {/* Spotify Connection */}
            <Pressable
              style={styles.accountRow}
              onPress={handleSpotifyReconnect}
            >
              <View style={styles.accountTextContainer}>
                <Text style={styles.accountText}>Spotify Connection</Text>
                <Text style={styles.accountStatus}>
                  Reconnect your Spotify account
                </Text>
              </View>
              <Text style={styles.arrow}>›</Text>
            </Pressable>

            {/* Promo Code */}
            {!isPremium && (
              <View style={styles.promoContainer}>
                <Text style={styles.promoLabel}>Promo Code</Text>
                <Text style={styles.promoDescription}>
                  Early users can enter a code to bypass subscription
                </Text>
                <View style={styles.promoInputContainer}>
                  <TextInput
                    placeholder="Enter promo code"
                    placeholderTextColor="#888"
                    value={promoCode}
                    onChangeText={setPromoCode}
                    style={styles.promoInput}
                    autoCapitalize="characters"
                  />
                  <Pressable
                    style={[
                      styles.promoButton,
                      (!promoCode || isLoading) && styles.promoButtonDisabled,
                    ]}
                    onPress={handlePromoRedeem}
                    disabled={!promoCode || isLoading}
                  >
                    <Text style={styles.promoButtonText}>
                      {isLoading ? "..." : "Redeem"}
                    </Text>
                  </Pressable>
                </View>
                <Text style={styles.promoExample}>
                  Example: EARLYACCESS2024
                </Text>
              </View>
            )}

            {/* Premium Status */}
            {isPremium && (
              <View style={styles.premiumContainer}>
                <Text style={styles.premiumTitle}>⭐ Premium Active</Text>
                <Text style={styles.premiumDescription}>
                  You have full access to all RITMO features
                </Text>
              </View>
            )}
          </View>

          {/* Danger Zone */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Danger Zone</Text>
            <Pressable style={styles.logoutButton} onPress={handleLogout}>
              <Text style={styles.logoutText}>Logout</Text>
            </Pressable>
          </View>

          {/* App Info */}
          <View style={styles.footer}>
            <Text style={styles.version}>RITMO v1.0.0</Text>
            <Text style={styles.copyright}>© 2024 RITMO Music</Text>
          </View>
        </ScrollView>

        {/* Permission Education Modal */}
        <PermissionEducationModal
          visible={modalVisible}
          step={modalStep}
          onContinue={handlePermissionModalContinue}
          onClose={() => setModalVisible(false)}
        />
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { padding: 20 },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    color: "white",
    fontSize: 16,
  },
  header: {
    marginTop: 50,
    marginBottom: 30,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: {
    fontSize: 32,
    fontWeight: "bold",
    color: "white",
  },
  premiumBadge: {
    backgroundColor: "#FFD700",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  premiumBadgeText: {
    color: "#000",
    fontSize: 12,
    fontWeight: "bold",
  },
  section: {
    marginBottom: 30,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "white",
    marginBottom: 16,
  },
  settingRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 24,
    paddingVertical: 8,
  },
  settingTextContainer: {
    flex: 1,
    marginRight: 16,
  },
  settingText: {
    color: "white",
    fontSize: 16,
    fontWeight: "500",
    marginBottom: 4,
  },
  settingDescription: {
    color: "#CCCCCC",
    fontSize: 14,
    marginBottom: 4,
    lineHeight: 18,
  },
  settingRequirement: {
    color: "#888888",
    fontSize: 12,
    fontStyle: "italic",
  },
  debugButton: {
    marginTop: 8,
    padding: 8,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderRadius: 6,
    alignSelf: "flex-start",
  },
  debugButtonText: {
    color: "#007AFF",
    fontSize: 12,
    fontWeight: "500",
  },
  zipCodeContainer: {
    backgroundColor: "rgba(255,255,255,0.1)",
    padding: 16,
    borderRadius: 12,
    marginTop: 8,
  },
  zipCodeLabel: {
    color: "white",
    fontSize: 14,
    fontWeight: "500",
    marginBottom: 8,
  },
  zipCodeInput: {
    backgroundColor: "rgba(255,255,255,0.1)",
    color: "white",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    fontSize: 16,
  },
  zipCodeHelp: {
    color: "#CCCCCC",
    fontSize: 12,
    marginTop: 6,
  },
  accountRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.1)",
  },
  accountTextContainer: {
    flex: 1,
  },
  accountText: {
    color: "white",
    fontSize: 16,
    fontWeight: "500",
  },
  accountStatus: {
    color: "#CCCCCC",
    fontSize: 14,
    marginTop: 2,
  },
  arrow: {
    color: "white",
    fontSize: 20,
    fontWeight: "bold",
  },
  promoContainer: {
    backgroundColor: "rgba(255,255,255,0.05)",
    padding: 16,
    borderRadius: 12,
    marginTop: 16,
  },
  promoLabel: {
    color: "white",
    fontSize: 16,
    fontWeight: "500",
    marginBottom: 4,
  },
  promoDescription: {
    color: "#CCCCCC",
    fontSize: 14,
    marginBottom: 12,
  },
  promoInputContainer: {
    flexDirection: "row",
    marginBottom: 8,
  },
  promoInput: {
    flex: 1,
    backgroundColor: "rgba(255,255,255,0.1)",
    color: "white",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    marginRight: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    fontSize: 16,
  },
  promoButton: {
    backgroundColor: "#007AFF",
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 8,
    justifyContent: "center",
  },
  promoButtonDisabled: {
    backgroundColor: "#666666",
    opacity: 0.6,
  },
  promoButtonText: {
    color: "white",
    fontWeight: "600",
    fontSize: 14,
  },
  promoExample: {
    color: "#888888",
    fontSize: 12,
    fontStyle: "italic",
  },
  premiumContainer: {
    backgroundColor: "rgba(255,215,0,0.1)",
    padding: 16,
    borderRadius: 12,
    marginTop: 16,
    borderWidth: 1,
    borderColor: "rgba(255,215,0,0.3)",
  },
  premiumTitle: {
    color: "#FFD700",
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 4,
  },
  premiumDescription: {
    color: "#CCCCCC",
    fontSize: 14,
  },
  logoutButton: {
    backgroundColor: "rgba(255,77,77,0.2)",
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(255,77,77,0.3)",
  },
  logoutText: {
    color: "#FF4D4D",
    fontSize: 16,
    fontWeight: "600",
  },
  footer: {
    alignItems: "center",
    marginTop: 40,
  },
  version: {
    color: "#888888",
    fontSize: 14,
    marginBottom: 4,
  },
  copyright: {
    color: "#666666",
    fontSize: 12,
  },
});