// /screens/AuthScreen.js
import React, { useState, useEffect } from 'react'
import {
  SafeAreaView,
  View,
  Image,
  Text,
  Pressable,
  Alert,
  StyleSheet,
} from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import * as WebBrowser from 'expo-web-browser'
import * as AuthSession from 'expo-auth-session'
import { supabase } from '../supabase'

// Let the in-app browser complete any pending auth session
WebBrowser.maybeCompleteAuthSession()

// Spotify’s OAuth endpoints
const discovery = {
  authorizationEndpoint: 'https://accounts.spotify.com/authorize',
  tokenEndpoint:         'https://accounts.spotify.com/api/token',
}

export default function AuthScreen({ onSignIn }) {
  const [loading, setLoading] = useState(false)

  // 1) Build the redirect URI for your app
  const redirectUri = AuthSession.makeRedirectUri({
    scheme: 'ritmo',     // must match expo.scheme in app.json
    useProxy: true       // uses Expo’s auth proxy URL
  })
  console.log('🔗 redirectUri =', redirectUri)

  // 2) Prepare the PKCE auth request
  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId:    'e7f407a30cb0463f9049946b24ada8b2',
      scopes: [
        'user-read-email',
        'user-read-recently-played',
        'playlist-read-private',
        'playlist-modify-private'
      ],
      redirectUri,
      usePKCE:      true,        // Spotify requires PKCE
      responseType: 'code',      // so we can exchange code for tokens
    },
    discovery
  )

  // 3) When Spotify redirects back with “code”, exchange it for a Supabase session
  useEffect(() => {
    if (response?.type === 'success' && response.params.code) {
      const code = response.params.code
      supabase.auth
        .exchangeCodeForSession(code)
        .then(({ error }) => {
          if (error) throw error
          // now that Supabase has your tokens, fetch the session
          return supabase.auth.getSession()
        })
        .then(({ data: { session } }) => {
          // notify App.js that we have a user
          onSignIn(session.user)
        })
        .catch((err) => {
          console.error('❌ exchangeCodeForSession failed', err)
          Alert.alert('Auth Error', err.message)
        })
    }
  }, [response])

  // 4) Kick off the flow when the button is pressed
  const onSpotifyPress = () => {
    if (!request) return Alert.alert('Auth not ready')
    setLoading(true)
    promptAsync({ useProxy: true })
      .finally(() => setLoading(false))
  }

  return (
    <LinearGradient colors={['#040306','#131624']} style={styles.container}>
      <SafeAreaView style={{ height: 80 }} />
      <View style={styles.content}>
        <Image
          source={require('../assets/images/logo.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.tagline}>
          Your songs exactly when you want to hear them.
        </Text>
        <Pressable
          style={styles.button}
          onPress={onSpotifyPress}
          disabled={loading || !request}
        >
          <Text style={styles.buttonText}>Continue with Spotify</Text>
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