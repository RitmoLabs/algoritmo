// App.js - Fixed with better session handling

import AsyncStorage from "@react-native-async-storage/async-storage";
import { NavigationContainer } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import * as Localization from "expo-localization";
import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, LogBox } from "react-native";
import Toast from "react-native-toast-message";
import "react-native-url-polyfill/auto";
import LocationService from "./src/services/LocationService";
import { supabase } from "./supabase";
LogBox.ignoreAllLogs();
// import NotificationService from './services/NotificationService'
import PermissionEducationModal from "./src/components/PermissionEducationModal";
import { toastConfig } from "./src/constants/ToastConfig";
import AuthStack from "./src/navigation/AuthStack";
import MainStack from "./src/navigation/MainStack";

const ensureTimezoneIsSaved = async (userId, timezone) => {
  // console.log(`🕐 Ensuring timezone ${timezone} is saved for user ${userId}`);

  try {
    const { error: updateError } = await supabase.from("users").upsert(
      {
        id: userId,
        timezone: timezone,
      },
      { onConflict: "id" }
    );

    if (updateError) {
      console.error("❌ Failed to save timezone:", updateError);
      return false;
    }

    const { data: verifyData, error: verifyError } = await supabase
      .from("users")
      .select("timezone")
      .eq("id", userId)
      .single();

    if (verifyError || !verifyData) {
      console.error("❌ Failed to verify timezone:", verifyError);
      return false;
    }

    // console.log("✅ Timezone verified in database:", verifyData.timezone);

    if (!verifyData.timezone || verifyData.timezone === "UTC") {
      console.warn("⚠️ Timezone is still UTC, trying again...");

      const { error: retryError } = await supabase
        .from("users")
        .update({ timezone: timezone })
        .eq("id", userId);

      if (!retryError) {
        await new Promise((resolve) => setTimeout(resolve, 500));

        const { data: retryVerify } = await supabase
          .from("users")
          .select("timezone")
          .eq("id", userId)
          .single();

        // console.log("🔄 Retry verification:", retryVerify?.timezone);
        return retryVerify?.timezone === timezone;
      }
    }

    return verifyData.timezone === timezone;
  } catch (error) {
    console.error("❌ Error in ensureTimezoneIsSaved:", error);
    return false;
  }
};

export default function App() {
  const [user, setUser] = useState(null);
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [permissionStep, setPermissionStep] = useState(1);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [userSettings, setUserSettings] = useState({});

  const isMounted = useRef(true);
  const sessionCheckTimeout = useRef(null);
  useEffect(() => {
    // console.log("🚀 App mounted - Starting authentication check");
    isMounted.current = true;

    const calendars = Localization.getCalendars();
    const deviceTimezone =
      calendars?.[0]?.timeZone || Localization.timezone || "America/New_York";

    // Set a timeout to prevent infinite loading
    sessionCheckTimeout.current = setTimeout(() => {
      if (isMounted.current && isCheckingSession) {
        // console.warn("⚠️ Session check timeout - forcing state update");
        setIsCheckingSession(false);
      }
    }, 10000); // 10 second timeout

    // Single auth state change handler
    const handleAuthStateChange = async (event, session) => {
      if (!isMounted.current) return;

      // console.log(
      //   `📲 Auth event: ${event}`,
      //   session ? "Session exists" : "No session"
      // );

      const currentUser = session?.user;

      if (currentUser) {
        // console.log("✅ User authenticated:", currentUser.id);

        try {
          // Don't await this - let it run in background
          ensureTimezoneIsSaved(currentUser.id, deviceTimezone)
            .then((timezoneSaved) => {
              if (isMounted.current && timezoneSaved) {
                // console.log("✅ Timezone saved, handling permissions...");
                handlePermissionFlow(currentUser.id);
              }
            })
            .catch((err) => console.error("❌ Timezone save error:", err));

          setUser(currentUser);
        } catch (error) {
          console.error("❌ Error in auth state change:", error);
        }
      } else {
        // console.log("❌ User logged out or no session");
        LocationService.stopTracking();
        setUser(null);
      }

      if (isMounted.current) {
        setIsCheckingSession(false);
      }
    };

    // Subscribe to auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(handleAuthStateChange);

    // Check for existing session
    const checkExistingSession = async () => {
      try {
        // console.log("🔍 Checking for existing session...");
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();

        if (error) {
          console.warn("⚠️ getSession error:", error.message);
          if (isMounted.current) {
            setIsCheckingSession(false);
          }
          return;
        }

        if (session?.user) {
          // console.log("🎯 Found existing session for user:", session.user.id);
          // The auth state change handler will be called automatically
          // so we don't need to set user state here
        } else {
          // console.log("❌ No existing session found");
          if (isMounted.current) {
            setIsCheckingSession(false);
          }
        }
      } catch (err) {
        console.warn("⚠️ getSession failed:", err.message);
        if (isMounted.current) {
          setIsCheckingSession(false);
        }
      }
    };

    checkExistingSession();

    return () => {
      // console.log("🧹 Cleaning up App component");
      isMounted.current = false;
      if (sessionCheckTimeout.current) {
        clearTimeout(sessionCheckTimeout.current);
      }
      subscription.unsubscribe();
    };
  }, []);

  const handlePermissionFlow = async (userId) => {
    if (!isMounted.current) return;

    try {
      // console.log("🔐 Starting permission flow for user:", userId);

      // Check if user has already completed permission flow
      const hasCompletedPermissions = await AsyncStorage.getItem(
        "hasCompletedPermissions"
      );

      if (hasCompletedPermissions === "true") {
        await LocationService.startBackgroundTracking(userId);
        // NotificationService.setupNotifications(userId)
        return;
      }

      // Show first permission modal
      // console.log("📋 Showing permission modal step 1");
      setPermissionStep(1);
      setShowPermissionModal(true);
    } catch (error) {
      console.error("❌ Error in permission flow:", error);
    }
  };

  const handlePermissionModalContinue = async () => {
    if (!isMounted.current || !user) return;

    try {
      if (permissionStep === 1) {
        console.log(
          "📍 Step 1: Closing modal first, then requesting foreground permission"
        );

        // Close the modal FIRST and wait for it to fully animate out
        setShowPermissionModal(false);

        // Wait for modal to close completely before showing system dialog
        setTimeout(async () => {
          if (!isMounted.current) return;

          console.log("📍 Now requesting foreground permissions...");
          const { status } = await Location.requestForegroundPermissionsAsync();
          const foregroundGranted = status === "granted";
          console.log("📍 Foreground permission result:", foregroundGranted);

          if (foregroundGranted) {
            console.log(
              "✅ Foreground permission granted, showing step 2 modal"
            );

            // Show step 2 modal - system popup is now closed
            setPermissionStep(2);
            setShowPermissionModal(true);
          } else {
            console.warn("⚠️ Foreground permission denied");

            await AsyncStorage.setItem("hasCompletedPermissions", "true");
          }
          await saveUserSettings({
            location_enabled: true,
            weather_enabled: true,
          });
        }, 400); // Wait for modal animation
      } else {
        console.log(
          "📍 Step 2: Closing modal first, then requesting background permission"
        );

        // Close the modal FIRST and wait for it to fully animate out
        setShowPermissionModal(false);

        // Wait for modal to close completely before showing system dialog
        setTimeout(async () => {
          if (!isMounted.current) return;

          console.log("📍 Now requesting background permissions...");

          // Request background permission specifically
          let backgroundGranted = false;
          try {
            const { status } =
              await Location.requestBackgroundPermissionsAsync();
            backgroundGranted = status === "granted";
            console.log("📍 Background permission result:", backgroundGranted);
          } catch (error) {
            console.error("❌ Error requesting background permission:", error);
          }

          // Store background permission status in AsyncStorage instead
          await AsyncStorage.setItem(
            "background_location_enabled",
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
          await saveUserSettings({
            location_enabled: true,
            weather_enabled: true,
          });
          await AsyncStorage.setItem("hasCompletedPermissions", "true");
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
      if (!user) {
        console.warn("❌ No user found when saving settings");
        return false;
      }

      const { location_enabled, weather_enabled, ...safeUpdates } = updates;

      // Merge updates with existing settings
      const newSettings = {
        ...userSettings,
        ...safeUpdates,
        updated_at: new Date().toISOString(),
      };

      console.log("💾 Saving user settings:", {
        user_id: user.id,
        ...newSettings,
      });

      const { data, error } = await supabase
        .from("user_settings")
        .upsert({
          user_id: user.id,
          ...newSettings,
        })
        .select();

      if (error) {
        console.error("❌ Error saving settings:", error);
        console.error("Full error details:", JSON.stringify(error, null, 2));
        return false;
      }

      console.log("✅ Settings saved successfully:", data);
      setUserSettings(newSettings);
      return true;
    } catch (error) {
      console.error("❌ Unexpected error saving settings:", error);
      return false;
    }
  };

  const testLocationSave = async (userId) => {
    // console.log("🧪 TEST: Manually saving location...");
    try {
      const success = await LocationService.manuallySaveCurrentLocation(userId);
      if (success) {
        // console.log("✅ Manual location save successful!");
      } else {
        // console.log("❌ Manual location save failed");
      }
    } catch (error) {
      // console.error("💥 Manual location test error:", error);
    }
  };

  // Call this after user login in your App.js
  // Add this in your handleAuthStateChange after setUser(currentUser);
  if (user) {
    // Test location save after 3 seconds
    setTimeout(() => {
      testLocationSave(user.id);
    }, 3000);
  }
  // If we're checking session for too long, show loading
  if (isCheckingSession) {
    // console.log("⏳ Still checking session...");
    return (
      <LinearGradient
        colors={["#040306", "#131624"]}
        style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
      >
        <Image
          source={require("./assets/images/splash.png")}
          style={{ width: 150, height: 150, marginBottom: 20 }}
          resizeMode="contain"
        />
        <ActivityIndicator size="large" color="#1DB954" />
      </LinearGradient>
    );
  }

  return (
    <>
      <NavigationContainer>
        {user ? <MainStack /> : <AuthStack />}
      </NavigationContainer>
      <Toast config={toastConfig} bottomOffset={150} />
      <PermissionEducationModal
        visible={showPermissionModal}
        onContinue={handlePermissionModalContinue}
        step={permissionStep}
        onClose={() => setShowPermissionModal(false)}
      />
    </>
  );
}
