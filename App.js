// App.js - With two-stage permission flow

import AsyncStorage from "@react-native-async-storage/async-storage";
import { NavigationContainer } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import * as Localization from "expo-localization";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Image, LogBox } from "react-native";
import "react-native-url-polyfill/auto";
import PermissionEducationModal from "./components/PermissionEducationModal";
import MainStack from "./navigation/MainStack";
import AuthScreen from "./screens/AuthScreen";
import PaywallScreen from "./screens/PaywallScreen";
import LocationService from "./services/LocationService";
import NotificationService from "./services/NotificationService";
import {
  addEntitlementListener,
  checkPremiumEntitlement,
  initRevenueCat,
} from "./services/RevenueCatService";
import { useInitialDataStore } from "./store/initialDataStore";
import { usePlaylistsStore } from "./store/playlistsStore";
import { useSettingsStore } from "./store/settingsStore";
import { supabase } from "./supabase";
import { getGreeting } from "./utils/UIHelpers";

LogBox.ignoreAllLogs();

// Fetch user details, greeting, and settings in one call (single query with nested selects, like playlistsStore)
const fetchUserDetailsGreetingAndSettings = async (user) => {
  const userId = user.id;
  const { data, error } = await supabase
    .from("users")
    .select(
      `
      timezone,
      user_locations(
        user_id,
        latitude,
        longitude,
        location_category,
        time_of_day,
        time_of_day_category,
        day_of_week,
        day_of_week_category,
        weather_category,
        timestamp
      ),
      user_settings(*),
      user_subscriptions(
        is_active,
        expires_at
      )
    `,
    )
    .eq("id", userId)
    .order("timestamp", { foreignTable: "user_locations", ascending: false })
    .limit(1, { foreignTable: "user_locations" })
    .single();

  if (error) {
    console.error("fetchUserDetailsGreetingAndSettings:", error);
    return {
      greeting: "Good day",
      context: null,
      userSettings: null,
      isPremium: false,
    };
  }

  const locations = data?.user_locations ?? [];
  const context = locations[0] ?? null;
  const userTimezone = data?.timezone || "UTC";
  const timeOfDay = context?.time_of_day_category ?? null;
  const displayName =
    user?.user_metadata?.full_name || user?.email?.split("@")[0] || "there";
  const greeting = `${getGreeting(timeOfDay, userTimezone)}, ${displayName}`;

  const settings = data?.user_settings;
  const userSettings = Array.isArray(settings)
    ? (settings[0] ?? null)
    : (settings ?? null);

  const subs = data?.user_subscriptions ?? [];
  const now = new Date().toISOString();
  const activeSub = subs.find((s) => s?.is_active && s?.expires_at >= now);
  const isPremium = !!activeSub;

  return {
    greeting,
    context,
    userSettings,
    isPremium,
  };
};

const ensureTimezoneIsSaved = async (userId, timezone) => {
  console.log(`🕐 Ensuring timezone ${timezone} is saved for user ${userId}`);

  const { error: updateError } = await supabase.from("users").upsert(
    {
      id: userId,
      timezone: timezone,
    },
    { onConflict: "id" },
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

  console.log("✅ Timezone verified in database:", verifyData.timezone);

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

      console.log("🔄 Retry verification:", retryVerify?.timezone);
      return retryVerify?.timezone === timezone;
    }
  }

  return verifyData.timezone === timezone;
};

const initializeUserTimezoneAndPermissions = async (
  userId,
  deviceTimezone,
  handlePermissionFlow,
  context = "",
) => {
  try {
    const timezoneSaved = await ensureTimezoneIsSaved(userId, deviceTimezone);

    if (timezoneSaved) {
      console.log("✅ Timezone confirmed, checking permissions...");
      await new Promise((resolve) => setTimeout(resolve, 1000));
    } else {
      console.error(
        "❌ Failed to save timezone, showing permissions anyway...",
      );
    }

    // Check if we need to show permission flow
    await handlePermissionFlow(userId);
  } catch (error) {
    console.error(
      `❌ Error in ${context || "timezone/permission"} handler:`,
      error,
    );
  }
};

export default function App() {
  const [user, setUser] = useState(null);
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [permissionStep, setPermissionStep] = useState(1);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [isInitialDataReady, setIsInitialDataReady] = useState(false);
  const [isPremium, setIsPremium] = useState(false);
  const [hasCheckedEntitlement, setHasCheckedEntitlement] = useState(false);
  const [hadNoUser, setHadNoUser] = useState(false); // true when we've shown Auth (no user); used to show Auth with Generating (not splash) when user signs in

  // Safety net so the splash/loading state doesn't hang indefinitely
  useEffect(() => {
    let timeout;

    if (isCheckingSession) {
      timeout = setTimeout(() => {
        console.warn(
          "⚠️ Auth/session check taking too long, showing app UI anyway",
        );
        setIsCheckingSession(false);
      }, 10000); // 10s max for the splash-like loading state
    }

    return () => {
      if (timeout) clearTimeout(timeout);
    };
  }, [isCheckingSession]);

  useEffect(() => {
    const calendars = Localization.getCalendars();
    const deviceTimezone =
      calendars?.[0]?.timeZone || Localization.timezone || "America/New_York";

    // Subscribe to auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const u = session?.user;
      if (u) {
        console.log("✅ User authenticated:", u.id);

        setUser(u);
        setIsCheckingSession(false);

        initializeUserTimezoneAndPermissions(
          u.id,
          deviceTimezone,
          handlePermissionFlow,
          "auth state change",
        );
      } else {
        LocationService.stopTracking();
        setUser(null);
        setHadNoUser(false);
        setIsCheckingSession(false);
        setIsInitialDataReady(false);
        usePlaylistsStore.getState().clearPlaylists();
        useInitialDataStore.getState().clearInitialData();
      }
    });

    // Check for existing session
    // supabase.auth.getSession()
    //   .then(({ data: { session } }) => {
    //     if (session?.user) {
    //       console.log("🎯 Found existing session")

    //       setUser(session.user)
    //       setIsCheckingSession(false)

    //       initializeUserTimezoneAndPermissions(session.user.id, deviceTimezone, handlePermissionFlow, 'getSession')
    //     } else {
    //       console.log("❌ No existing session found")
    //       setIsCheckingSession(false)
    //     }
    //   })
    //   .catch(err => {
    //     console.warn("⚠️ getSession() failed:", err.message)
    //     setIsCheckingSession(false)
    //   })

    return () => subscription.unsubscribe();
  }, []);

  // Fetch user details + playlists before showing Home so greeting and playlists are ready on first paint
  useEffect(() => {
    if (!user) return;

    let cancelled = false;
    const run = async () => {
      try {
        const [userData, _] = await Promise.all([
          fetchUserDetailsGreetingAndSettings(user),
          usePlaylistsStore.getState().fetchAllPlaylists(user.id),
        ]);
        if (!cancelled) {
          if (userData?.userSettings) {
            useSettingsStore
              .getState()
              .setToggleWeatherEnabled(!!userData.userSettings.weather_enabled);
            useSettingsStore
              .getState()
              .setToggleLocationEnabled(
                !!userData.userSettings.location_enabled,
              );
          }
          useInitialDataStore.getState().setInitialData({
            user,
            greeting: userData.greeting,
            context: userData.context,
            userSettings: userData.userSettings ?? null,
            isPremium: userData.isPremium ?? false,
          });
          setIsInitialDataReady(true);
        }
      } catch (err) {
        console.error("Initial data fetch failed:", err);
        if (!cancelled) setIsInitialDataReady(true);
      }
    };
    run();

    const timeout = setTimeout(() => {
      if (!isInitialDataReady) {
        console.warn("⚠️ Initial data taking too long, showing Home anyway");
        setIsInitialDataReady(true);
      }
    }, 15000);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [user]);

  // Initialize RevenueCat after user is set and check entitlement
  useEffect(() => {
    if (!user) {
      // Ensure RevenueCat user context is reset on logout/account switch.
      initRevenueCat(null).catch((err) => {
        console.error("RevenueCat logout failed:", err);
      });
      setIsPremium(false);
      setHasCheckedEntitlement(false);
      return;
    }

    let listenerRemove = null;

    const setupRevenueCat = async () => {
      try {
        await initRevenueCat(user.id);
        const entitled = await checkPremiumEntitlement();
        setIsPremium(entitled);
        setHasCheckedEntitlement(true);

        listenerRemove = addEntitlementListener((entitled) => {
          setIsPremium(entitled);
        });
      } catch (err) {
        console.error("RevenueCat init failed:", err);
        setIsPremium(false);
        setHasCheckedEntitlement(true);
      }
    };
    setupRevenueCat();

    return () => {
      if (listenerRemove?.remove) listenerRemove.remove();
    };
  }, [user]);

  // When we're on Auth screen (no user, session checked), mark hadNoUser so that when user gets set (sign-in) we show Auth with Generating, not splash
  useEffect(() => {
    if (!isCheckingSession && !user) {
      setHadNoUser(true);
    }
  }, [isCheckingSession, user]);

  const handlePermissionFlow = async (userId) => {
    try {
      // Check actual permission status using LocationService
      const { foreground, background } =
        await LocationService.checkPermissions();

      if (foreground && background) {
        console.log("✅ Permissions already granted, starting tracking");
        await LocationService.startBackgroundTracking(userId);
        NotificationService.setupNotifications(userId);
        return;
      }

      // Show appropriate modal step based on which permissions are missing
      if (!foreground) {
        // Show first permission modal (foreground permission)
        setPermissionStep(1);
        setShowPermissionModal(true);
      } else if (!background) {
        // Foreground granted but background missing - show second modal
        setPermissionStep(2);
        setShowPermissionModal(true);
      }
    } catch (error) {
      console.error("❌ Error checking permissions:", error);
    }
  };

  const handlePermissionModalContinue = async () => {
    try {
      if (permissionStep === 1) {
        // First step - request foreground permission
        setShowPermissionModal(false);

        const permissions = await LocationService.requestPermissions();

        if (permissions.foreground) {
          console.log("✅ Foreground permission granted");
          // Show second modal immediately
          setPermissionStep(2);
          setShowPermissionModal(true);
        } else {
          console.warn("⚠️ Foreground permission denied");
          // Still proceed but tracking won't work
          await AsyncStorage.setItem("hasCompletedPermissions", "true");
        }
      } else {
        // Second step - request background permission
        setShowPermissionModal(false);

        const backgroundGranted =
          await LocationService.requestBackgroundPermission();

        if (backgroundGranted) {
          console.log("✅ Background permission granted, starting tracking");
          await LocationService.startBackgroundTracking(user.id);
          NotificationService.setupNotifications(user.id);
        } else {
          console.warn("⚠️ Background permission denied - limited tracking");
          // Still save completion status
        }

        await AsyncStorage.setItem("hasCompletedPermissions", "true");
      }
    } catch (error) {
      console.error("❌ Error handling permissions:", error);
    }
  };

  const SplashStyleLoading = () => (
    <LinearGradient
      colors={["#040306", "#131624"]}
      style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
    >
      <Image
        source={require("./assets/images/logo.png")}
        style={{ width: 150, height: 150, marginBottom: 20 }}
        resizeMode="contain"
      />
      <ActivityIndicator size="large" color="#1DB954" />
    </LinearGradient>
  );

  if (isCheckingSession) {
    return <SplashStyleLoading />;
  }

  if (!user) {
    return (
      <>
        <NavigationContainer>
          <AuthScreen
            onSignIn={setUser}
            initialDataLoading={!!(user && !isInitialDataReady)}
          />
        </NavigationContainer>
        <PermissionEducationModal
          visible={showPermissionModal}
          onContinue={handlePermissionModalContinue}
          step={permissionStep}
        />
      </>
    );
  }

  if (!hasCheckedEntitlement || !isInitialDataReady) {
    return <SplashStyleLoading />;
  }

  if (!isPremium) {
    return (
      <PaywallScreen
        onPurchaseComplete={async () => {
          const entitled = await checkPremiumEntitlement();
          setIsPremium(entitled);
        }}
      />
    );
  }

  return (
    <>
      <NavigationContainer>
        <MainStack userId={user?.id} />
      </NavigationContainer>

      <PermissionEducationModal
        visible={showPermissionModal}
        onContinue={handlePermissionModalContinue}
        step={permissionStep}
      />
    </>
  );
}
