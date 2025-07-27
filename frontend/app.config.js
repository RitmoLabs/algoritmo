import 'dotenv/config';

export default ({ config }) => ({
  ...config,
  name:        'RITMO',
  slug:        'ritmo',
  version:     '1.0.0',
  orientation: 'portrait',
  icon:        './assets/images/icon.png',
  scheme:      'ritmo',
  platforms:   ['ios','android','web'],
  userInterfaceStyle: 'automatic',
  extra: {
    // your env-vars here
    SUPABASE_URL:       process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY:  process.env.SUPABASE_ANON_KEY,
    eas: {
      projectId: '0c963ad7-897d-469f-add1-eaeb49fdeca7'
    }
  },
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.testuser.ritmo'
  },
  android: {
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      backgroundColor: '#ffffff'
    },
    edgeToEdgeEnabled: true,
    package: 'com.testuser.ritmo'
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
        image:           './assets/images/splash-icon.png',
        imageWidth:      200,
        resizeMode:      'contain',
        backgroundColor: '#ffffff'
      }
    ],
    'expo-localization',
    'expo-web-browser',
    'expo-secure-store'
  ],
  experiments: {
    typedRoutes: true
  }
});