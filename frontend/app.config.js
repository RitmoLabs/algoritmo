import "dotenv/config";

export default ({ config }) => ({
  ...config,
  owner: "wgoma",
  name: "RITMO",
  slug: "ritmo",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/images/appIcon.png",
  scheme: "ritmo",
  platforms: ["ios", "android", "web"],
  userInterfaceStyle: "automatic",
  updates: {
    url: `https://u.expo.dev/${process.env.EXPO_PROJECT_ID}`,
  },
  runtimeVersion: "1.0.0",
  extra: {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SPOTIFY_CLIENT_ID: process.env.SPOTIFY_CLIENT_ID,
    SPOTIFY_CLIENT_SECRET: process.env.SPOTIFY_CLIENT_SECRET,
    GOOGLE_PLACES_API_KEY: process.env.GOOGLE_PLACES_API_KEY,
    WEATHER_API_KEY: process.env.WEATHER_API_KEY,
    eas: {
      projectId: process.env.EXPO_PROJECT_ID,
    },
  },
  ios: {
    ...config.ios,
    icon: "./assets/images/appIcon.png",
    supportsTablet: true,
    buildNumber: "13",
    bundleIdentifier: "com.testuser.ritmo",
    infoPlist: {
      NSLocationWhenInUseUsageDescription:
        "RITMO uses your location to create personalized playlists based on where you are - home, gym, commute, or cafe.",
      NSLocationAlwaysAndWhenInUseUsageDescription:
        "RITMO tracks your location in the background to label every song you listen to with accurate context, building perfect ambient playlists over time. Your location data is private and only used for personalization.",
      UIBackgroundModes: ["location", "fetch"],
    },
    config: {
      googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY,
    },
  },
  android: {
    ...config.android,
    icon: "./assets/images/appIcon.png",
    adaptiveIcon: {
      foregroundImage: "./assets/images/appIcon.png",
    },
    edgeToEdgeEnabled: true,
    package: "com.testuser.ritmo",
    permissions: [
      "ACCESS_FINE_LOCATION",
      "ACCESS_COARSE_LOCATION",
      "ACCESS_BACKGROUND_LOCATION",
      "FOREGROUND_SERVICE",
      "FOREGROUND_SERVICE_LOCATION",
    ],
    foregroundService: {
      notificationTitle: "RITMO is tracking your location",
      notificationBody:
        "Used to personalize playlists based on your surroundings.",
    },
    config: {
      googleMaps: {
        apiKey: process.env.GOOGLE_MAPS_API_KEY,
      },
    },
  },
  web: {
    bundler: "metro",
    output: "static",
    favicon: "./assets/images/splash.png",
  },
  plugins: [
    "expo-router",
    [
      "expo-splash-screen",
      {
        image: "./assets/images/splash.png",
        imageWidth: 200,
        resizeMode: "contain",
        backgroundColor: "#000",
      },
    ],
    "expo-localization",
    "expo-web-browser",
    "expo-secure-store",
    [
      "expo-location",
      {
        locationAlwaysAndWhenInUsePermission:
          "RITMO tracks your location in the background to label every song you listen to with accurate context, building perfect ambient playlists over time.",
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
});
