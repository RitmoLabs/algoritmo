import 'dotenv/config';

export default ({ config }) => ({
  ...config,
  owner: 'wgoma',
  name: 'RITMO',
  slug: 'ritmo',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/appIcon.png',
  scheme: 'ritmo',
  platforms: ['ios', 'android', 'web'],
  userInterfaceStyle: 'automatic',
  splash: {
    image: './assets/images/splash.png',
    resizeMode: 'contain',
    backgroundColor: '#040306'
  },
  updates: {
    url: `https://u.expo.dev/${process.env.EXPO_PROJECT_ID || '0c963ad7-897d-469f-add1-eaeb49fdeca7'}`
  },
  runtimeVersion: '1.0.0',
  extra: {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SPOTIFY_CLIENT_ID: process.env.SPOTIFY_CLIENT_ID,
    SPOTIFY_CLIENT_SECRET: process.env.SPOTIFY_CLIENT_SECRET,
    GOOGLE_PLACES_API_KEY: process.env.GOOGLE_PLACES_API_KEY,
    WEATHER_API_KEY: process.env.WEATHER_API_KEY,
    REVENUECAT_APPLE_API_KEY: process.env.REVENUECAT_APPLE_API_KEY,
    REVENUECAT_GOOGLE_API_KEY: process.env.REVENUECAT_GOOGLE_API_KEY,
    REVENUECAT_ENTITLEMENT_ID: process.env.REVENUECAT_ENTITLEMENT_ID,
    REVENUECAT_OFFERING_ID: process.env.REVENUECAT_OFFERING_ID,
    REVENUECAT_PRODUCT_ID: process.env.REVENUECAT_PRODUCT_ID,
    eas: {
      projectId: '0c963ad7-897d-469f-add1-eaeb49fdeca7'
    }
  },
  ios: {
    ...config.ios,
    supportsTablet: false,
    buildNumber: "13",
    bundleIdentifier: 'com.testuser.ritmo',
    infoPlist: {
      NSLocationWhenInUseUsageDescription: 'RITMO uses your location to create personalized playlists based on where you are - home, gym, commute, or cafe.',
      NSLocationAlwaysAndWhenInUseUsageDescription: 'RITMO tracks your location in the background to label every song you listen to with accurate context, building perfect ambient playlists over time. Your location data is private and only used for personalization.',
      NSLocationAlwaysUsageDescription: 'Allow RITMO to access your location',
      NSFaceIDUsageDescription: 'Allow RITMO to access your Face ID biometric data.',
      UIBackgroundModes: ['location', 'fetch'],
      ITSAppUsesNonExemptEncryption: false,
      GMSApiKey: process.env.GOOGLE_MAPS_API_KEY
    },
    config: {
      googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY
    }
  },
  android: {
    ...config.android,
    adaptiveIcon: {
      foregroundImage: './assets/images/appIcon.png',
      backgroundColor: '#ffffff'
    },
    edgeToEdgeEnabled: true,
    package: 'com.testuser.ritmo',
    permissions: [
      'ACCESS_FINE_LOCATION',
      'ACCESS_COARSE_LOCATION',
      'ACCESS_BACKGROUND_LOCATION',
      'FOREGROUND_SERVICE',
      'FOREGROUND_SERVICE_LOCATION'
    ],
    foregroundService: {
      notificationTitle: "RITMO is tracking your location",
      notificationBody: "Used to personalize playlists based on your surroundings.",
    },
    config: {
      googleMaps: {
        apiKey: process.env.GOOGLE_MAPS_API_KEY
      }
    }
  },
  web: {
    bundler: 'metro',
    output: 'static',
    favicon: './assets/images/appIcon.png'
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash.png',
        resizeMode: 'contain',
        backgroundColor: '#040306'
      }
    ],
    'expo-localization',
    'expo-web-browser',
    'expo-secure-store',
    [
      'expo-location',
      {
        locationAlwaysAndWhenInUsePermission: 'RITMO tracks your location in the background to label every song you listen to with accurate context, building perfect ambient playlists over time.'
      }
    ]
  ],
  experiments: {
    typedRoutes: true
  }
});