import 'dotenv/config';

export default ({ config }) => ({
  ...config,
  name: 'RITMO',
  slug: 'ritmo',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'ritmo',
  platforms: ['ios', 'android', 'web'],
  userInterfaceStyle: 'automatic',
  extra: {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SPOTIFY_CLIENT_ID: process.env.SPOTIFY_CLIENT_ID,
    GOOGLE_PLACES_API_KEY: process.env.GOOGLE_PLACES_API_KEY,
    WEATHER_API_KEY: process.env.WEATHER_API_KEY,
    eas: {
      projectId: '0c963ad7-897d-469f-add1-eaeb49fdeca7'
    }
  },
  ios: {
    ...config.ios,
    supportsTablet: true,
    bundleIdentifier: 'com.testuser.ritmo',
    infoPlist: {
      NSLocationWhenInUseUsageDescription:
        'Ritmo uses your location to personalize music playlists based on your environment.',
      NSLocationAlwaysAndWhenInUseUsageDescription:
        'Ritmo uses your location even in the background to improve your music recommendations.',
      UIBackgroundModes: ['location']
    },
    // Inject Google Maps API key for expo-location
    config: {
      googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY
    }
  },
  android: {
    ...config.android,
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      backgroundColor: '#ffffff'
    },
    edgeToEdgeEnabled: true,
    package: 'com.testuser.ritmo',
    permissions: [
      'ACCESS_FINE_LOCATION',
      'ACCESS_COARSE_LOCATION',
      'FOREGROUND_SERVICE'
    ],
    // Inject Google Maps API key for expo-location
    config: {
      googleMaps: {
        apiKey: process.env.GOOGLE_MAPS_API_KEY
      }
    }
  },
  web: {
    bundler: 'metro',
    output: 'static',
    favicon: './assets/images/favicon.png'
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash-icon.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: '#ffffff'
      }
    ],
    'expo-localization',
    'expo-web-browser',
    'expo-secure-store',
    // Removed expo-location plugin to avoid Google Maps injection errors.
  ],
  experiments: {
    typedRoutes: true
  }
});
