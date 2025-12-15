import 'react-native-url-polyfill/auto.js';
import { createClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';

const extras =
  Constants.expoConfig?.extra ||
  Constants.manifest?.extra || {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
  };

console.log('🧪 Supabase ENV loaded:', {
  SUPABASE_URL: extras.SUPABASE_URL,
  SUPABASE_ANON_KEY: extras.SUPABASE_ANON_KEY?.slice(0, 10) + '...'
});

export const supabase = createClient(
  extras.SUPABASE_URL,
  extras.SUPABASE_ANON_KEY,
  {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  }
);