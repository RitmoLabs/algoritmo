// screens/AuthScreen.js
import React, { useState } from 'react'
import { SafeAreaView, View, Image, Text, Pressable, Alert, StyleSheet } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import * as WebBrowser from 'expo-web-browser'
import { makeRedirectUri } from 'expo-auth-session'
import { supabase } from '../supabase'

// complete any pending Expo proxy auth
WebBrowser.maybeCompleteAuthSession()

export default function AuthScreen({ onSignIn }) {
  const [loading, setLoading] = useState(false)

  // Must match the URI you just whitelisted
  const redirectUri = makeRedirectUri({
    scheme: 'ritmo',
    // no proxy: we want the real deep link
    useProxy: false
  })
  console.log('🔗 redirectUri =', redirectUri)

  // Kick off Supabase's hosted /authorize URL
  const onSpotifyPress = async () => {
    setLoading(true)
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'spotify',
      options: { redirectTo: redirectUri }
    })
    setLoading(false)

    if (error) {
      return Alert.alert('Auth Error', error.message)
    }

    // Open the browser to Supabase’s /authorize → Spotify → back to your app
    await WebBrowser.openAuthSessionAsync(data.url, redirectUri)
  }

  return (
    <LinearGradient colors={['#040306','#131624']} style={styles.container}>
      <SafeAreaView style={{ height: 80 }} />
      <View style={styles.content}>
        <Image source={require('../assets/images/logo.png')}
               style={styles.logo}
               resizeMode="contain" />
        <Text style={styles.tagline}>
          Your songs exactly when you want to hear them.
        </Text>
        <Pressable
          style={styles.button}
          onPress={onSpotifyPress}
          disabled={loading}
        >
          <Text style={styles.buttonText}>
            Continue with Spotify
          </Text>
        </Pressable>
      </View>
    </LinearGradient>
  )
}

const styles = StyleSheet.create({
  container:  { flex:1 },
  content:    { flex:1, alignItems:'center', justifyContent:'center', padding:16 },
  logo:       { width:150, height:150 },
  tagline:    { color:'#fff', fontSize:30, fontWeight:'bold', textAlign:'center', marginTop:40 },
  button:     { backgroundColor:'#1DB954', padding:10, marginTop:40, width:300, borderRadius:25, alignItems:'center' },
  buttonText: { color:'#fff', fontSize:18, fontWeight:'600' }
})